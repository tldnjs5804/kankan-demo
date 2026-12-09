// Custom 플랜 시연: 스크린골프 "타석 및 장비 배정" 맞춤 기능.
// 공통 엔진(손님이 고른 룸을 그대로 고정, 대여 장비는 메모)과
// 맞춤 엔진(타석 방향·정원 조건 + 장비 재고를 함께 보고, 시작 전 예약은 자동 재배치, 안 되면 가까운 시간 제안)을
// 같은 예약 요청 순서로 돌려 단계별 스냅샷을 만든다. DB와 분리된 순수 함수.

export type Hand = 'R' | 'L';
export type ClubKind = 'M' | 'L';

export interface Bay {
  id: number;
  name: string;
  capacity: number;
  /** 좌타 가능(좌·우타 겸용) 타석 */
  lefty: boolean;
  tag: string;
}

export interface GolfRequest {
  id: string;
  name: string;
  party: number;
  /** 좌타 손님이 한 명이라도 있으면 L */
  hand: Hand;
  /** 시작 시각(시) */
  start: number;
  hours: number;
  /** 대여 클럽 세트 수 */
  rent: Partial<Record<ClubKind, number>>;
  /** 공통 엔진에서 손님이 고른 룸 */
  pick: number;
}

export interface GolfBooking extends GolfRequest {
  bay: number;
}

export type Assignment = Record<string, number>;
export type Outcome = 'OK' | 'SHIFTED' | 'REJECTED' | 'HAND_MISMATCH' | 'CLUB_SHORT';
export type Shortage = Partial<Record<ClubKind, number>>;

export const OPEN = 17;
export const CLOSE = 23;
/** 가정값: 18홀 1인 요금, 대여 클럽 1세트 요금 */
export const PRICE_PER_PERSON = 25_000;
export const CLUB_FEE = 5_000;
export const CLUB_KINDS: ClubKind[] = ['M', 'L'];
export const CLUB_LABEL: Record<ClubKind, string> = { M: '우타 클럽', L: '좌타 클럽' };

export const GOLF_BAYS: Bay[] = [
  { id: 1, name: '1번 룸', capacity: 4, lefty: false, tag: '우타 · 4인' },
  { id: 2, name: '2번 룸', capacity: 4, lefty: true, tag: '좌·우타 · 4인' },
  { id: 3, name: '3번 룸', capacity: 8, lefty: false, tag: '대형 · 8인' },
];
export const GOLF_STOCK: Record<ClubKind, number> = { M: 3, L: 1 };

const end = (b: { start: number; hours: number }) => b.start + b.hours;
const overlaps = (a: { start: number; hours: number }, b: { start: number; hours: number }) => a.start < end(b) && b.start < end(a);
const fits = (bay: Bay, r: GolfRequest) => r.party <= bay.capacity && (r.hand === 'R' || bay.lefty);

/** 배정 비용: 남는 정원 + 좌타룸을 우타 손님이 쓰는 비용 + 기존 배정에서 옮기는 비용 */
const cost = (bay: Bay, r: GolfRequest, prev: Assignment) =>
  bay.capacity - r.party + (bay.lefty && r.hand === 'R' ? 3 : 0) + (prev[r.id] !== undefined && prev[r.id] !== bay.id ? 1 : 0);

/**
 * 모든 요청을 조건(정원·타석 방향·시간 겹침)에 맞게 배정하고, 비용 합이 가장 작은 배정을 돌려준다.
 * 비용이 같으면 먼저 찾은(룸 번호가 작은) 배정. 수용할 수 없으면 null.
 */
export function assignBays(bays: Bay[], reqs: GolfRequest[], prev: Assignment = {}): Assignment | null {
  // 선택지가 적은 요청부터 놓아야 탐색이 빨리 끝난다
  const order = [...reqs].sort((a, b) => bays.filter((x) => fits(x, a)).length - bays.filter((x) => fits(x, b)).length);
  let best: Assignment | null = null;
  let bestCost = Infinity;
  const cur: Assignment = {};
  const placed: GolfBooking[] = [];

  const walk = (k: number, acc: number) => {
    if (acc >= bestCost) return;
    if (k === order.length) {
      best = { ...cur };
      bestCost = acc;
      return;
    }
    const r = order[k];
    for (const bay of bays) {
      if (!fits(bay, r)) continue;
      if (placed.some((p) => p.bay === bay.id && overlaps(p, r))) continue;
      cur[r.id] = bay.id;
      placed.push({ ...r, bay: bay.id });
      walk(k + 1, acc + cost(bay, r, prev));
      placed.pop();
      delete cur[r.id];
    }
  };
  walk(0, 0);
  const found: Assignment | null = best;
  if (!found) return null;
  // 입력 순서대로 키를 정리(표시·비교용)
  const out: Assignment = {};
  for (const r of reqs) out[r.id] = found[r.id];
  return out;
}

/** 시간대별(from~to, 1시간 칸) 대여 클럽 사용량 */
export function clubUsage(bookings: GolfRequest[], from = OPEN, to = CLOSE): Record<ClubKind, number[]> {
  const out = Object.fromEntries(CLUB_KINDS.map((k) => [k, Array<number>(to - from).fill(0)])) as Record<ClubKind, number[]>;
  for (const b of bookings) {
    for (let h = b.start; h < end(b); h++) {
      if (h < from || h >= to) continue;
      for (const k of CLUB_KINDS) out[k][h - from] += b.rent[k] ?? 0;
    }
  }
  return out;
}

/** 요청 r의 이용 시간 동안 재고를 넘는 클럽 수(r이 빌린 수량까지만) */
function shortageFor(all: GolfRequest[], r: GolfRequest, stock: Record<ClubKind, number>): Shortage {
  const use = clubUsage(all);
  const short: Shortage = {};
  for (const k of CLUB_KINDS) {
    const want = r.rent[k] ?? 0;
    if (!want) continue;
    let over = 0;
    for (let h = Math.max(OPEN, r.start); h < Math.min(CLOSE, end(r)); h++) {
      const withR = use[k][h - OPEN];
      // r이 들어오기 전부터 재고를 넘던 몫은 r이 못 빌린 수량이 아니다
      const already = Math.max(0, withR - want - stock[k]);
      over = Math.max(over, withR - stock[k] - already);
    }
    if (over > 0) short[k] = Math.min(want, over);
  }
  return short;
}

export interface BeforeResult {
  outcome: Exclude<Outcome, 'SHIFTED'>;
  bookings: GolfBooking[];
  bay: number | null;
  short: Shortage;
}

/** 공통 엔진: 손님이 고른 룸(차 있으면 정원이 되는 첫 빈 룸)에 고정. 타석 방향·장비 재고는 보지 않는다. */
export function placeBefore(bays: Bay[], stock: Record<ClubKind, number>, bookings: GolfBooking[], r: GolfRequest): BeforeResult {
  const free = (bay: Bay) => r.party <= bay.capacity && !bookings.some((b) => b.bay === bay.id && overlaps(b, r));
  const picked = bays.find((b) => b.id === r.pick);
  const bay = picked && free(picked) ? picked : bays.find(free);
  if (!bay) return { outcome: 'REJECTED', bookings, bay: null, short: {} };
  const next = [...bookings, { ...r, bay: bay.id }];
  if (r.hand === 'L' && !bay.lefty) return { outcome: 'HAND_MISMATCH', bookings: next, bay: bay.id, short: {} };
  const short = shortageFor(next, r, stock);
  return { outcome: Object.keys(short).length ? 'CLUB_SHORT' : 'OK', bookings: next, bay: bay.id, short };
}

export interface Move {
  id: string;
  name: string;
  from: number;
  to: number;
}
export type ShiftReason = 'BAY' | 'CLUB';

export interface AfterResult {
  outcome: Extract<Outcome, 'OK' | 'SHIFTED' | 'REJECTED'>;
  bookings: GolfBooking[];
  moved: Move[];
  /** SHIFTED일 때 원래 시간이 안 된 이유 */
  reasons: ShiftReason[];
}

/**
 * 맞춤 엔진: 원래 시간에 조건·재고가 맞으면 (필요하면 시작 전 예약을 옮겨서) 확정,
 * 안 되면 +1h, -1h, +2h, -2h 순서로 가까운 시간을 제안한다(시연에서는 손님이 수락).
 */
export function placeAfter(bays: Bay[], stock: Record<ClubKind, number>, bookings: GolfBooking[], r: GolfRequest): AfterResult {
  const prev: Assignment = Object.fromEntries(bookings.map((b) => [b.id, b.bay]));
  const clubsOk = (all: GolfRequest[]) => {
    const use = clubUsage(all);
    return CLUB_KINDS.every((k) => use[k].every((n) => n <= stock[k]));
  };

  const reasons: ShiftReason[] = [];
  for (const d of [0, 1, -1, 2, -2]) {
    const start = r.start + d;
    if (start < OPEN || start + r.hours > CLOSE) continue;
    const all: GolfRequest[] = [...bookings, { ...r, start }];
    const a = assignBays(bays, all, prev);
    const clubOk = clubsOk(all);
    if (d === 0) {
      if (!a) reasons.push('BAY');
      if (!clubOk) reasons.push('CLUB');
    }
    if (!a || !clubOk) continue;
    const next = all.map((b) => ({ ...b, bay: a[b.id] }));
    const moved = bookings.filter((b) => a[b.id] !== b.bay).map((b) => ({ id: b.id, name: b.name, from: b.bay, to: a[b.id] }));
    return { outcome: d === 0 ? 'OK' : 'SHIFTED', bookings: next, moved, reasons: d === 0 ? [] : reasons };
  }
  return { outcome: 'REJECTED', bookings, moved: [], reasons };
}

// ---------------------------------------------------------------------------
// 시연 시나리오

export type BookingStatus = 'OK' | 'HAND_MISMATCH' | 'CLUB_SHORT';
export type NoteTone = 'good' | 'warn' | 'bad' | 'info';

export interface ShownBooking extends GolfBooking {
  status: BookingStatus;
  /** 이번 단계에 새로 들어온 예약 */
  fresh: boolean;
  /** 이번 단계에 옮겨진 예약: 이전 룸 */
  movedFrom: number | null;
  /** 손님이 처음 요청한 시작 시각과 다르면 그 시각 */
  askedStart: number | null;
  short: Shortage;
  revenue: number;
}

export interface SideKpi {
  accepted: number;
  rejected: number;
  issues: number;
  revenue: number;
}

export interface SideSnap {
  outcome: Outcome | 'SUMMARY';
  note: { tone: NoteTone; title: string; body: string };
  bookings: ShownBooking[];
  rejected: GolfRequest[];
  clubs: Record<ClubKind, number[]>;
  moved: Move[];
  kpi: SideKpi;
}

export interface GolfStep {
  key: string;
  title: string;
  request: GolfRequest | null;
  before: SideSnap;
  after: SideSnap;
}

export interface GolfStory {
  storeName: string;
  bays: Bay[];
  stock: Record<ClubKind, number>;
  open: number;
  close: number;
  steps: GolfStep[];
}

/** 예약 요청이 들어온 순서(시연 시나리오) */
export const GOLF_REQUESTS: GolfRequest[] = [
  { id: 'kim', name: '김도윤', party: 2, hand: 'R', start: 18, hours: 2, rent: {}, pick: 2 },
  { id: 'park', name: '박지훈', party: 2, hand: 'R', start: 19, hours: 2, rent: { M: 2 }, pick: 3 },
  { id: 'lee', name: '이하린', party: 1, hand: 'L', start: 19, hours: 2, rent: { L: 1 }, pick: 2 },
  { id: 'choi', name: '최민재 외 5명', party: 6, hand: 'R', start: 20, hours: 2, rent: { M: 1 }, pick: 3 },
  { id: 'jung', name: '정수아', party: 3, hand: 'R', start: 20, hours: 2, rent: { M: 2 }, pick: 2 },
];

const rentCount = (r: GolfRequest) => CLUB_KINDS.reduce((n, k) => n + (r.rent[k] ?? 0), 0);
/** 요청 한 건의 매출(이용료 + 대여료) */
export const valueOf = (r: GolfRequest) => r.party * PRICE_PER_PERSON + rentCount(r) * CLUB_FEE;
export const won = (n: number) => `${n.toLocaleString('ko-KR')}원`;
const hh = (h: number) => `${h}시`;
const span = (r: { start: number; hours: number }) => `${hh(r.start)}~${hh(end(r))}`;
export const rentText = (rent: Partial<Record<ClubKind, number>>) =>
  CLUB_KINDS.filter((k) => rent[k]).map((k) => `${CLUB_LABEL[k]} ${rent[k]}세트`).join(' · ') || '클럽 지참';

const kpiOf = (bookings: ShownBooking[], rejected: GolfRequest[]): SideKpi => ({
  accepted: bookings.length,
  rejected: rejected.length,
  issues: bookings.filter((b) => b.status !== 'OK').length,
  revenue: bookings.reduce((n, b) => n + b.revenue, 0),
});

export function buildGolfStory(bays: Bay[] = GOLF_BAYS, stock: Record<ClubKind, number> = GOLF_STOCK, reqs: GolfRequest[] = GOLF_REQUESTS): GolfStory {
  const bayName = (id: number | null) => bays.find((b) => b.id === id)?.name ?? '';
  const steps: GolfStep[] = [];

  // 적용 전 상태
  let bBookings: GolfBooking[] = [];
  const bStatus: Record<string, { status: BookingStatus; short: Shortage }> = {};
  const bRejected: GolfRequest[] = [];
  // 적용 후 상태
  let aBookings: GolfBooking[] = [];
  const aRejected: GolfRequest[] = [];
  const asked: Record<string, number> = {};

  for (const r of reqs) {
    // ---- 적용 전: 공통 엔진
    const b = placeBefore(bays, stock, bBookings, r);
    bBookings = b.bookings;
    if (b.outcome === 'REJECTED') bRejected.push(r);
    else bStatus[r.id] = { status: b.outcome, short: b.short };

    const bShown: ShownBooking[] = bBookings.map((x) => {
      const st = bStatus[x.id];
      const shortSets = CLUB_KINDS.reduce((n, k) => n + (st.short[k] ?? 0), 0);
      // 좌타 불일치는 현장에서 바꿀 룸이 없어 환불, 장비 부족은 못 빌려준 세트만큼 대여료가 빠진다
      const revenue = st.status === 'HAND_MISMATCH' ? 0 : valueOf(x) - shortSets * CLUB_FEE;
      return { ...x, status: st.status, short: st.short, fresh: x.id === r.id, movedFrom: null, askedStart: null, revenue };
    });
    const bNote = ((): SideSnap['note'] => {
      if (b.outcome === 'REJECTED')
        return { tone: 'bad', title: '단체 예약 거절', body: `${r.party}인이 들어갈 룸이 이미 차 있어요. 손님이 고른 룸이 고정돼 있어 옮길 수 없어요 (−${won(valueOf(r))}).` };
      if (b.outcome === 'HAND_MISMATCH')
        return { tone: 'bad', title: '좌타 손님이 우타 전용 룸에 배정', body: `좌타 가능한 룸이 차 있어서 ${bayName(b.bay)}이 잡혔어요. 현장에서 바꿔 줄 룸이 없어 환불해야 해요 (−${won(valueOf(r))}).` };
      if (b.outcome === 'CLUB_SHORT') {
        const s = CLUB_KINDS.filter((k) => b.short[k]).map((k) => `${CLUB_LABEL[k]} ${b.short[k]}세트`).join(', ');
        return { tone: 'bad', title: '대여 클럽 부족 — 현장에서 알게 됨', body: `재고를 보지 않고 예약을 받았어요. ${hh(r.start)}에 ${s}가 모자라 대여료를 못 받고 불만이 남아요.` };
      }
      const bay = bays.find((x) => x.id === b.bay)!;
      if (bay.lefty && r.hand === 'R') return { tone: 'warn', title: `손님이 고른 ${bay.name}에 고정`, body: '좌타 손님이 쓸 수 있는 유일한 룸을 우타 손님이 먼저 차지했어요.' };
      if (bay.capacity - r.party >= 4) return { tone: 'warn', title: `손님이 고른 ${bay.name}에 고정`, body: `${r.party}인 손님이 ${bay.capacity}인 대형룸을 차지했어요. 이 시간엔 단체 예약을 받을 수 없어요.` };
      return { tone: 'info', title: `손님이 고른 ${bay.name}에 고정`, body: '예약 순서대로 룸이 정해지고, 대여 장비는 메모로만 남아요.' };
    })();

    // ---- 적용 후: 맞춤 엔진
    const a = placeAfter(bays, stock, aBookings, r);
    aBookings = a.bookings;
    if (a.outcome === 'REJECTED') aRejected.push(r);
    const placed = aBookings.find((x) => x.id === r.id);
    if (placed && placed.start !== r.start) asked[r.id] = r.start;
    const movedMap = Object.fromEntries(a.moved.map((m) => [m.id, m.from]));
    const aShown: ShownBooking[] = aBookings.map((x) => ({
      ...x,
      status: 'OK',
      short: {},
      fresh: x.id === r.id,
      movedFrom: movedMap[x.id] ?? null,
      askedStart: asked[x.id] ?? null,
      revenue: valueOf(x),
    }));
    const aNote = ((): SideSnap['note'] => {
      if (!placed) return { tone: 'bad', title: '수용할 수 없음', body: '가까운 시간에도 조건에 맞는 룸·장비가 없어요.' };
      const bay = bayName(placed.bay);
      if (a.outcome === 'SHIFTED') {
        const why = [a.reasons.includes('BAY') && '빈 타석', a.reasons.includes('CLUB') && '대여 클럽'].filter(Boolean).join('과 ');
        const lack = why ? `${hh(r.start)}에는 ${why}이 모자라다는 걸` : `${hh(r.start)}은 영업시간에 맞지 않는다는 걸`;
        return {
          tone: 'good',
          title: `${hh(r.start)} 대신 ${hh(placed.start)} 제안 → 손님 확정`,
          body: `${lack} 예약 단계에서 먼저 알려 주고, 다 되는 ${span(placed)} ${bay}을 제안했어요. 현장 문제를 예약 전에 막았어요.`,
        };
      }
      if (a.moved.length) {
        const mv = a.moved.map((m) => `${m.name} ${bayName(m.from)}→${bayName(m.to)}`).join(', ');
        return { tone: 'good', title: `시작 전 예약 ${a.moved.length}건 자동 재배치 → ${bay} 확보`, body: `${mv}. 시간·조건은 그대로라 손님에게는 룸 번호 변경 문자만 가요.` };
      }
      return {
        tone: 'good',
        title: `조건에 맞는 ${bay} 자동 배정`,
        body: `${r.hand === 'L' ? '좌타 가능한 룸' : '인원에 맞는 가장 작은 룸'}을 고르고, ${rentText(r.rent) === '클럽 지참' ? '좌타룸·대형룸은 아껴 뒀어요' : `${rentText(r.rent)}을 시간대 재고에서 미리 잡아 뒀어요`}.`,
      };
    })();

    steps.push({
      key: r.id,
      title: `${r.name} 손님 예약 요청`,
      request: r,
      before: { outcome: b.outcome, note: bNote, bookings: bShown, rejected: [...bRejected], clubs: clubUsage(bBookings), moved: [], kpi: kpiOf(bShown, bRejected) },
      after: { outcome: a.outcome, note: aNote, bookings: aShown, rejected: [...aRejected], clubs: clubUsage(aBookings), moved: a.moved, kpi: kpiOf(aShown, aRejected) },
    });
  }

  // 요약 단계: 마지막 상태에서 강조만 지운다
  const lastStep = steps[steps.length - 1];
  const calm = (s: SideSnap): ShownBooking[] => s.bookings.map((x) => ({ ...x, fresh: false, movedFrom: null }));
  const bk = lastStep.before.kpi;
  const ak = lastStep.after.kpi;
  steps.push({
    key: 'summary',
    title: '오늘 저녁 결과',
    request: null,
    before: {
      ...lastStep.before,
      outcome: 'SUMMARY',
      bookings: calm(lastStep.before),
      note: { tone: 'bad', title: `예약 ${bk.accepted}건 · 거절 ${bk.rejected}건 · 현장 문제 ${bk.issues}건`, body: `손님이 고른 룸 고정, 장비는 메모뿐이라 문제는 손님이 도착한 뒤에야 드러나요. 저녁 매출 ${won(bk.revenue)}.` },
    },
    after: {
      ...lastStep.after,
      outcome: 'SUMMARY',
      bookings: calm(lastStep.after),
      moved: [],
      note: { tone: 'good', title: `예약 ${ak.accepted}건 · 거절 ${ak.rejected}건 · 현장 문제 ${ak.issues}건`, body: `타석 조건과 장비 재고를 예약 단계에서 같이 맞춰 저녁 매출 ${won(ak.revenue)} (+${won(ak.revenue - bk.revenue)}).` },
    },
  });

  return { storeName: '칸칸 스크린골프 판교(가상 매장)', bays, stock, open: OPEN, close: CLOSE, steps };
}
