// 공실 처리 엔진: 1순위 대기 → 2순위 대기 → 당김 → 타임딜.
// 모든 함수는 순수 함수다. 입력 상태와 now만 보고 결정을 돌려주며, 반영은 서비스 계층이 한다.
import { contains, overlaps, sameKstDay, subtract, type Range } from './time';
import {
  HOUR,
  OFFER_CUTOFF,
  OFFER_MIN_WINDOW,
  PULLABLE_REASONS,
  PULL_MIN_LEAD,
  MIN,
  type DecideInput,
  type Decision,
  type Ms,
  type Offer,
  type Reservation,
  type ReservationSource,
  type Settings,
  type Vacancy,
  type VacancyReason,
  type VacancyStage,
  type WaitEntry,
} from './types';

export interface VacancySeed {
  resourceId: number;
  startAt: Ms;
  endAt: Ms;
  reason: VacancyReason;
  stage: VacancyStage;
  pullUsed: boolean;
}

export interface Fill {
  vacancyId: number;
  startAt: Ms;
  endAt: Ms;
  /** 채우고 남은 구간. 부모의 사유·단계·당김 여부를 물려받는다. */
  children: VacancySeed[];
}

/**
 * 제안 응답 제한 시간. 기본은 설정값이고, 공실 시작까지 남은 시간의 1/3을 넘지 않도록 줄인다(최소 3분).
 * 10분 미만 남았으면 null → 제안하지 않고 타임딜로 넘긴다.
 */
export function offerWindowMs(now: Ms, vacancyStart: Ms, s: Settings): Ms | null {
  const remaining = vacancyStart - now;
  if (remaining < OFFER_CUTOFF) return null;
  return Math.min(s.offerMinutes * MIN, Math.max(OFFER_MIN_WINDOW, Math.floor(remaining / 3)));
}

const fitsVacancy = (v: Vacancy, w: { resourceId: number } & Range) =>
  w.resourceId === v.resourceId && contains(v, w);

/**
 * 당김 후보 조건(경계값 포함):
 * - 같은 룸, 같은 날, 공실 뒤에 시작하는 확정 예약
 * - 이용 시간 ≤ 공실 길이
 * - 공실 시작까지 60분 이상
 * - 비게 될 뒷 슬롯(후보의 원래 시작)이 지금부터 N시간 이상 뒤
 */
export function isPullCandidate(v: Vacancy, r: Reservation, now: Ms, s: Settings): boolean {
  return (
    r.resourceId === v.resourceId &&
    r.status === 'CONFIRMED' &&
    r.startAt >= v.endAt &&
    sameKstDay(r.startAt, v.startAt) &&
    r.endAt - r.startAt <= v.endAt - v.startAt &&
    v.startAt - now >= PULL_MIN_LEAD &&
    r.startAt - now >= s.pullMinHours * HOUR
  );
}

export const canPull = (v: Vacancy, s: Settings): boolean =>
  s.pullEnabled && !v.pullUsed && PULLABLE_REASONS.includes(v.reason);

const byCreated = (a: WaitEntry, b: WaitEntry) => a.createdAt - b.createdAt || a.id - b.id;

/** 다음에 할 일을 결정한다. 한 번에 한 명에게만 제안한다. */
export function decideVacancy(input: DecideInput): Decision {
  const { vacancy: v, waitlists, reservations, offers, now, settings: s } = input;
  if (v.status !== 'OPEN') return { type: 'NONE' };
  if (now >= v.endAt) return { type: 'EXPIRE' };
  if (offers.some((o) => o.vacancyId === v.id && o.status === 'PENDING')) return { type: 'WAIT' };
  if (v.stage === 'TIMEDEAL') return { type: 'TIMEDEAL' };

  const window = offerWindowMs(now, v.startAt, s);
  if (window === null) return { type: 'TIMEDEAL' };
  const expiresAt = now + window;

  const busy = new Set(offers.filter((o) => o.status === 'PENDING').map((o) => o.customerId));
  const tried = offers.filter((o) => o.vacancyId === v.id);
  const triedWait = new Set(tried.map((o) => o.waitlistId).filter((x): x is number => x !== null));
  const triedRes = new Set(tried.map((o) => o.reservationId).filter((x): x is number => x !== null));

  const waitCandidate = (rank: 1 | 2): WaitEntry | undefined =>
    waitlists
      .filter(
        (w) =>
          w.status === 'ACTIVE' &&
          w.rank === rank &&
          fitsVacancy(v, w) &&
          !triedWait.has(w.id) &&
          !busy.has(w.customerId) &&
          (rank === 1 || !rank1StillPossible(w, input)),
      )
      .sort(byCreated)[0];

  const stages: Exclude<VacancyStage, 'TIMEDEAL'>[] = ['RANK1', 'RANK2', 'PULL'];
  for (const stage of stages.slice(stages.indexOf(v.stage as Exclude<VacancyStage, 'TIMEDEAL'>))) {
    if (stage === 'RANK1' || stage === 'RANK2') {
      const w = waitCandidate(stage === 'RANK1' ? 1 : 2);
      if (w) {
        return {
          type: 'OFFER', stage, kind: 'WAITLIST', waitlistId: w.id, reservationId: null,
          customerId: w.customerId, expiresAt, discountPct: 0,
        };
      }
      continue;
    }
    if (!canPull(v, s)) continue;
    const r = reservations
      .filter((x) => isPullCandidate(v, x, now, s) && !triedRes.has(x.id) && !busy.has(x.customerId))
      .sort((a, b) => a.startAt - b.startAt || a.id - b.id)[0];
    if (r) {
      return {
        type: 'OFFER', stage, kind: 'PULL', waitlistId: null, reservationId: r.id,
        customerId: r.customerId, expiresAt, discountPct: s.pullDiscountPct,
      };
    }
  }
  return { type: 'TIMEDEAL' };
}

/**
 * "1순위와 2순위가 동시에 비면 1순위로 배정": 이 2순위 대기의 1순위 짝이 아직 1순위 단계인
 * 다른 열린 공실에 들어갈 수 있고 그 공실에서 아직 제안받지 않았다면, 2순위로는 제안하지 않는다.
 */
function rank1StillPossible(rank2: WaitEntry, input: DecideInput): boolean {
  const partners = input.waitlists.filter(
    (w) => w.groupId === rank2.groupId && w.rank === 1 && w.status === 'ACTIVE',
  );
  return partners.some((p) =>
    input.vacancies.some(
      (u) =>
        u.id !== input.vacancy.id &&
        u.status === 'OPEN' &&
        u.stage === 'RANK1' &&
        fitsVacancy(u, p) &&
        !input.offers.some((o) => o.vacancyId === u.id && o.waitlistId === p.id && o.status !== 'PENDING'),
    ),
  );
}

const childrenOf = (v: Vacancy, used: Range, pullUsed = v.pullUsed): VacancySeed[] =>
  subtract(v, used).map((r) => ({
    resourceId: v.resourceId, startAt: r.startAt, endAt: r.endAt, reason: v.reason, stage: v.stage, pullUsed,
  }));

export type AcceptPlan =
  | { ok: false; reason: 'NOT_PENDING' | 'EXPIRED' | 'VACANCY_GONE' | 'TARGET_GONE' }
  | {
      ok: true;
      create: { customerId: number; resourceId: number; startAt: Ms; endAt: Ms; source: ReservationSource } | null;
      move: { reservationId: number; startAt: Ms; endAt: Ms; discountPct: number } | null;
      releaseReservationId: number | null;
      fulfillWaitlistId: number | null;
      voidWaitlistIds: number[];
      voidOfferIds: number[];
      newVacancies: VacancySeed[];
      fill: Fill;
    };

export interface AcceptInput {
  offer: Offer;
  vacancy: Vacancy;
  waitlists: WaitEntry[];
  reservations: Reservation[];
  offers: Offer[];
  now: Ms;
  settings: Settings;
}

/**
 * 제안 수락 시 일어날 변화를 계산한다. 원자성(동시 수락 경합)은 서비스 계층의 트랜잭션과
 * slot_hold UNIQUE 제약이 보장하고, 여기서는 규칙상 어떤 변화가 일어나야 하는지만 정한다.
 */
export function planAccept(i: AcceptInput): AcceptPlan {
  const { offer: o, vacancy: v, now } = i;
  if (o.status !== 'PENDING') return { ok: false, reason: 'NOT_PENDING' };
  if (now >= o.expiresAt) return { ok: false, reason: 'EXPIRED' };
  if (v.status !== 'OPEN' || v.id !== o.vacancyId) return { ok: false, reason: 'VACANCY_GONE' };

  // 비게 되는 원래 슬롯: 아직 지나지 않은 부분만, 새 자리와 겹치는 부분은 제외
  const vacated = (src: Reservation, target: { resourceId: number } & Range): Range[] => {
    const future = { startAt: Math.max(src.startAt, now), endAt: src.endAt };
    return subtract(future, src.resourceId === target.resourceId ? target : null);
  };

  if (o.kind === 'WAITLIST') {
    const w = i.waitlists.find((x) => x.id === o.waitlistId);
    if (!w || w.status !== 'ACTIVE' || !fitsVacancy(v, w)) return { ok: false, reason: 'TARGET_GONE' };
    const src = w.sourceReservationId === null
      ? undefined
      : i.reservations.find((r) => r.id === w.sourceReservationId && r.status === 'CONFIRMED');
    if (w.sourceReservationId !== null && !src) return { ok: false, reason: 'TARGET_GONE' };

    const voidWaitlistIds = i.waitlists
      .filter(
        (x) =>
          x.id !== w.id &&
          x.status === 'ACTIVE' &&
          (x.groupId === w.groupId || (w.sourceReservationId !== null && x.sourceReservationId === w.sourceReservationId)),
      )
      .map((x) => x.id);
    const voidOfferIds = i.offers
      .filter((x) => x.status === 'PENDING' && x.id !== o.id && x.waitlistId !== null && voidWaitlistIds.includes(x.waitlistId))
      .map((x) => x.id);

    return {
      ok: true,
      create: { customerId: w.customerId, resourceId: w.resourceId, startAt: w.startAt, endAt: w.endAt, source: 'WAITLIST' },
      move: null,
      releaseReservationId: src ? src.id : null,
      fulfillWaitlistId: w.id,
      voidWaitlistIds,
      voidOfferIds,
      newVacancies: src
        ? vacated(src, w).map((r) => ({
            resourceId: src.resourceId, ...r, reason: 'RANK_MOVED' as const, stage: 'RANK1' as const, pullUsed: false,
          }))
        : [],
      fill: { vacancyId: v.id, startAt: w.startAt, endAt: w.endAt, children: childrenOf(v, w) },
    };
  }

  const r = i.reservations.find((x) => x.id === o.reservationId);
  if (!r || r.status !== 'CONFIRMED') return { ok: false, reason: 'TARGET_GONE' };
  const target = { resourceId: v.resourceId, startAt: v.startAt, endAt: v.startAt + (r.endAt - r.startAt) };
  if (target.endAt > v.endAt) return { ok: false, reason: 'TARGET_GONE' };
  return {
    ok: true,
    create: null,
    move: { reservationId: r.id, startAt: target.startAt, endAt: target.endAt, discountPct: o.discountPct },
    releaseReservationId: null,
    fulfillWaitlistId: null,
    voidWaitlistIds: [],
    voidOfferIds: [],
    // 당김으로 비는 뒷 슬롯: 연쇄 당김 금지
    newVacancies: vacated(r, target).map((x) => ({
      resourceId: r.resourceId, ...x, reason: 'PULLED_FORWARD' as const, stage: 'RANK1' as const, pullUsed: true,
    })),
    fill: { vacancyId: v.id, ...target, children: childrenOf(v, target, true) },
  };
}

/**
 * 일반 예약·타임딜 예약 요청이 열린 공실과 겹치는지 판단한다.
 * 대기·당김 제안이 진행 중인 공실 칸은 막고, 타임딜 공실 칸은 채운다.
 */
export function planBooking(
  req: { resourceId: number } & Range,
  vacancies: Vacancy[],
): { ok: true; fills: Fill[] } | { ok: false; reason: 'IN_PROCESS' } {
  const hit = vacancies.filter((v) => v.status === 'OPEN' && v.resourceId === req.resourceId && overlaps(v, req));
  if (hit.some((v) => v.stage !== 'TIMEDEAL')) return { ok: false, reason: 'IN_PROCESS' };
  return {
    ok: true,
    fills: hit.map((v) => {
      const used = { startAt: Math.max(v.startAt, req.startAt), endAt: Math.min(v.endAt, req.endAt) };
      return { vacancyId: v.id, ...used, children: childrenOf(v, used) };
    }),
  };
}
