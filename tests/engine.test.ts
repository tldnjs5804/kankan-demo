import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SETTINGS,
  HOUR,
  MIN,
  type DecideInput,
  type Offer,
  type Reservation,
  type Settings,
  type Vacancy,
  type WaitEntry,
} from '@/lib/engine/types';
import {
  canReserve,
  canWaitlist,
  checkinCheck,
  decideVacancy,
  isPullCandidate,
  makeQrToken,
  nextEventAt,
  noShowDue,
  offerWindowMs,
  planAccept,
  planBooking,
  reconfirmAction,
  verifyQrToken,
} from '@/lib/engine';

// ── 픽스처 ──────────────────────────────────────────────
// 2026-12-08 00:00 KST
const DAY0 = Date.UTC(2026, 11, 7, 15, 0, 0);
const at = (h: number, m = 0, day = 0) => DAY0 + day * 24 * HOUR + h * HOUR + m * MIN;
const S: Settings = { ...DEFAULT_SETTINGS };

let seq = 1000;
const vac = (p: Partial<Vacancy> = {}): Vacancy => ({
  id: ++seq, storeId: 1, resourceId: 1, startAt: at(15), endAt: at(16),
  reason: 'CUSTOMER_CANCEL', stage: 'RANK1', pullUsed: false, status: 'OPEN', createdAt: at(12), ...p,
});
const wait = (p: Partial<WaitEntry> = {}): WaitEntry => ({
  id: ++seq, storeId: 1, customerId: ++seq, groupId: ++seq, rank: 1, resourceId: 1,
  startAt: at(15), endAt: at(16), sourceReservationId: null, status: 'ACTIVE', createdAt: at(9), ...p,
});
const res = (p: Partial<Reservation> = {}): Reservation => ({
  id: ++seq, storeId: 1, customerId: ++seq, resourceId: 1, startAt: at(19), endAt: at(20),
  status: 'CONFIRMED', source: 'DIRECT', reconfirmSent: 0, reconfirmed: false, createdAt: at(9, 0, -3), ...p,
});
const offer = (p: Partial<Offer> = {}): Offer => ({
  id: ++seq, vacancyId: 0, kind: 'WAITLIST', waitlistId: null, reservationId: null, customerId: 0,
  expiresAt: at(12, 15), discountPct: 0, status: 'PENDING', createdAt: at(12), ...p,
});
const input = (v: Vacancy, p: Partial<DecideInput> = {}): DecideInput => ({
  vacancy: v, vacancies: [v], waitlists: [], reservations: [], offers: [], now: at(12), settings: S, ...p,
});

// ── 1. 단계 진행 ─────────────────────────────────────────
describe('공실 처리 순서: 1순위 → 2순위 → 당김 → 타임딜', () => {
  const v = vac();
  const w1 = wait({ rank: 1 });
  const w2 = wait({ rank: 2 });
  const later = res({ startAt: at(19), endAt: at(20) });

  it('1순위 대기자가 있으면 1순위에게 할인 없이 제안한다', () => {
    const d = decideVacancy(input(v, { waitlists: [w1, w2], reservations: [later] }));
    expect(d).toMatchObject({ type: 'OFFER', stage: 'RANK1', kind: 'WAITLIST', waitlistId: w1.id, discountPct: 0 });
  });

  it('1순위가 응답하지 않으면 2순위에게 할인 없이 제안한다', () => {
    const o = offer({ vacancyId: v.id, waitlistId: w1.id, customerId: w1.customerId, status: 'EXPIRED' });
    const d = decideVacancy(input(v, { waitlists: [w1, w2], reservations: [later], offers: [o] }));
    expect(d).toMatchObject({ type: 'OFFER', stage: 'RANK2', waitlistId: w2.id, discountPct: 0 });
  });

  it('대기자가 모두 소진되면 뒷타임 예약자에게 할인율을 적용해 당김 제안한다', () => {
    const offers = [
      offer({ vacancyId: v.id, waitlistId: w1.id, customerId: w1.customerId, status: 'EXPIRED' }),
      offer({ vacancyId: v.id, waitlistId: w2.id, customerId: w2.customerId, status: 'DECLINED' }),
    ];
    const d = decideVacancy(input(v, { waitlists: [w1, w2], reservations: [later], offers }));
    expect(d).toMatchObject({ type: 'OFFER', stage: 'PULL', kind: 'PULL', reservationId: later.id, discountPct: 5 });
  });

  it('당김 후보도 없으면 타임딜로 노출한다', () => {
    const offers = [
      offer({ vacancyId: v.id, waitlistId: w1.id, status: 'EXPIRED' }),
      offer({ vacancyId: v.id, waitlistId: w2.id, status: 'EXPIRED' }),
      offer({ vacancyId: v.id, kind: 'PULL', reservationId: later.id, status: 'EXPIRED' }),
    ];
    expect(decideVacancy(input(v, { waitlists: [w1, w2], reservations: [later], offers }))).toEqual({ type: 'TIMEDEAL' });
  });

  it('진행 중인 제안이 있으면 새 제안을 만들지 않는다 (한 번에 한 명)', () => {
    const o = offer({ vacancyId: v.id, waitlistId: w1.id, status: 'PENDING' });
    expect(decideVacancy(input(v, { waitlists: [w1, w2], offers: [o] }))).toEqual({ type: 'WAIT' });
  });

  it('같은 순위가 여럿이면 등록 순서대로 제안한다', () => {
    const early = wait({ rank: 1, createdAt: at(8) });
    const late = wait({ rank: 1, createdAt: at(10) });
    expect(decideVacancy(input(v, { waitlists: [late, early] }))).toMatchObject({ waitlistId: early.id });
  });

  it('이미 다른 제안을 받고 있는 고객은 건너뛴다', () => {
    const busy = wait({ rank: 1, createdAt: at(8) });
    const free = wait({ rank: 1, createdAt: at(10) });
    const other = offer({ vacancyId: 999, customerId: busy.customerId, status: 'PENDING' });
    expect(decideVacancy(input(v, { waitlists: [busy, free], offers: [other] }))).toMatchObject({ waitlistId: free.id });
  });

  it('공실 범위에 들어가지 않는 대기(다른 룸, 더 긴 이용시간)는 후보가 아니다', () => {
    const otherRoom = wait({ resourceId: 2 });
    const tooLong = wait({ endAt: at(17) });
    expect(decideVacancy(input(v, { waitlists: [otherRoom, tooLong] }))).toEqual({ type: 'TIMEDEAL' });
  });

  it('공실 종료 시각이 지나면 만료한다', () => {
    expect(decideVacancy(input(v, { now: at(16) }))).toEqual({ type: 'EXPIRE' });
  });
});

// ── 2. 응답 시간 ─────────────────────────────────────────
describe('응답 제한 시간', () => {
  it('여유가 있으면 설정값(15분)을 쓴다', () => {
    expect(offerWindowMs(at(12), at(15), S)).toBe(15 * MIN);
  });
  it('공실 시작이 임박하면 남은 시간의 1/3로 줄인다', () => {
    expect(offerWindowMs(at(14, 30), at(15), S)).toBe(10 * MIN);
  });
  it('하한은 3분이다', () => {
    expect(offerWindowMs(at(14, 50), at(15), S)).toBe(Math.max(3 * MIN, (10 * MIN) / 3));
  });
  it('10분 미만 남으면 제안하지 않는다(null) → 타임딜', () => {
    expect(offerWindowMs(at(14, 51), at(15), S)).toBeNull();
    const v = vac();
    expect(decideVacancy(input(v, { now: at(14, 55), waitlists: [wait()] }))).toEqual({ type: 'TIMEDEAL' });
  });
  it('제안 만료 시각은 now + 응답 시간이다', () => {
    const v = vac();
    const w = wait();
    expect(decideVacancy(input(v, { waitlists: [w] }))).toMatchObject({ expiresAt: at(12, 15) });
  });
  it('응답 시간이 지나 만료된 제안 다음에는 다음 사람에게 넘어간다', () => {
    const v = vac();
    const a = wait({ createdAt: at(8) });
    const b = wait({ createdAt: at(9) });
    const expired = offer({ vacancyId: v.id, waitlistId: a.id, customerId: a.customerId, status: 'EXPIRED' });
    expect(decideVacancy(input(v, { waitlists: [a, b], offers: [expired], now: at(12, 15) }))).toMatchObject({
      waitlistId: b.id,
    });
  });
  it('다음 이벤트 시각으로 진행 중 제안의 만료 시각을 돌려준다', () => {
    const o = offer({ expiresAt: at(12, 15) });
    expect(nextEventAt({ now: at(12), offers: [o], vacancies: [], reservations: [], settings: S })).toBe(at(12, 15));
  });
});

// ── 3. 1·2순위 동시 공실 ─────────────────────────────────
describe('1순위와 2순위가 동시에 비면 1순위로 배정', () => {
  it('2순위 공실은 그 사람의 1순위 공실이 열려 있으면 그 사람을 건너뛴다', () => {
    const v1 = vac({ startAt: at(15), endAt: at(16) });
    const v2 = vac({ startAt: at(17), endAt: at(18) });
    const g = 77;
    const r1 = wait({ groupId: g, customerId: 5, rank: 1, startAt: at(15), endAt: at(16) });
    const r2 = wait({ groupId: g, customerId: 5, rank: 2, startAt: at(17), endAt: at(18) });
    const base = { vacancies: [v1, v2], waitlists: [r1, r2] };
    // 2순위 공실을 먼저 처리해도 이 사람에게는 제안하지 않는다
    expect(decideVacancy(input(v2, base))).toEqual({ type: 'TIMEDEAL' });
    // 1순위 공실은 1순위로 제안한다
    expect(decideVacancy(input(v1, base))).toMatchObject({ stage: 'RANK1', waitlistId: r1.id });
  });
  it('1순위 공실이 이미 1순위 단계를 지났다면 2순위로 제안할 수 있다', () => {
    const v1 = vac({ startAt: at(15), endAt: at(16), stage: 'TIMEDEAL' });
    const v2 = vac({ startAt: at(17), endAt: at(18) });
    const r1 = wait({ groupId: 78, customerId: 6, rank: 1, startAt: at(15), endAt: at(16) });
    const r2 = wait({ groupId: 78, customerId: 6, rank: 2, startAt: at(17), endAt: at(18) });
    expect(decideVacancy(input(v2, { vacancies: [v1, v2], waitlists: [r1, r2] }))).toMatchObject({
      stage: 'RANK2',
      waitlistId: r2.id,
    });
  });
});

// ── 4. 수락 효과 ─────────────────────────────────────────
describe('제안 수락 계획(planAccept)', () => {
  it('2순위로 이동하면 같은 묶음의 나머지 대기는 소멸하고 원래 예약 슬롯은 RANK_MOVED 공실이 된다', () => {
    const own = res({ id: 500, customerId: 9, resourceId: 2, startAt: at(19), endAt: at(20) });
    const v = vac({ startAt: at(15), endAt: at(16) });
    const r1 = wait({ groupId: 90, customerId: 9, rank: 1, sourceReservationId: 500, startAt: at(14), endAt: at(15) });
    const r2 = wait({ groupId: 90, customerId: 9, rank: 2, sourceReservationId: 500, startAt: at(15), endAt: at(16) });
    const o = offer({ vacancyId: v.id, waitlistId: r2.id, customerId: 9, expiresAt: at(12, 15) });
    const r1Offer = offer({ vacancyId: 4242, waitlistId: r1.id, customerId: 9, status: 'PENDING' });
    const p = planAccept({ offer: o, vacancy: v, waitlists: [r1, r2], reservations: [own], offers: [o, r1Offer], now: at(12, 5), settings: S });
    expect(p.ok).toBe(true);
    if (!p.ok) return;
    expect(p.create).toMatchObject({ customerId: 9, resourceId: 1, startAt: at(15), endAt: at(16), source: 'WAITLIST' });
    expect(p.releaseReservationId).toBe(500);
    expect(p.fulfillWaitlistId).toBe(r2.id);
    expect(p.voidWaitlistIds).toEqual([r1.id]);
    expect(p.voidOfferIds).toEqual([r1Offer.id]);
    expect(p.newVacancies).toEqual([
      expect.objectContaining({ resourceId: 2, startAt: at(19), endAt: at(20), reason: 'RANK_MOVED', pullUsed: false }),
    ]);
    expect(p.fill).toEqual({ vacancyId: v.id, startAt: at(15), endAt: at(16), children: [] });
  });

  it('당김 수락 시 예약을 앞으로 옮기고 할인율을 기록하며, 뒷 슬롯은 PULLED_FORWARD 공실이 된다', () => {
    const v = vac({ startAt: at(15), endAt: at(17), stage: 'PULL' });
    const later = res({ startAt: at(19), endAt: at(20) });
    const o = offer({ vacancyId: v.id, kind: 'PULL', reservationId: later.id, customerId: later.customerId, discountPct: 5 });
    const p = planAccept({ offer: o, vacancy: v, waitlists: [], reservations: [later], offers: [o], now: at(12), settings: S });
    expect(p.ok).toBe(true);
    if (!p.ok) return;
    expect(p.move).toEqual({ reservationId: later.id, startAt: at(15), endAt: at(16), discountPct: 5 });
    expect(p.newVacancies).toEqual([
      expect.objectContaining({ startAt: at(19), endAt: at(20), reason: 'PULLED_FORWARD', pullUsed: true }),
    ]);
    // 남은 16~17시는 자식 공실로 남되 다시 당기지 않는다
    expect(p.fill.children).toEqual([expect.objectContaining({ startAt: at(16), endAt: at(17), pullUsed: true })]);
  });

  it('만료되었거나 이미 처리된 제안은 수락할 수 없다', () => {
    const v = vac();
    const w = wait();
    const base = { vacancy: v, waitlists: [w], reservations: [], settings: S };
    const expired = offer({ vacancyId: v.id, waitlistId: w.id, expiresAt: at(12, 15) });
    expect(planAccept({ ...base, offer: expired, offers: [expired], now: at(12, 15) })).toEqual({ ok: false, reason: 'EXPIRED' });
    const taken = offer({ vacancyId: v.id, waitlistId: w.id, status: 'ACCEPTED' });
    expect(planAccept({ ...base, offer: taken, offers: [taken], now: at(12) })).toEqual({ ok: false, reason: 'NOT_PENDING' });
    const filled = { ...v, status: 'FILLED' as const };
    const o = offer({ vacancyId: v.id, waitlistId: w.id });
    expect(planAccept({ ...base, vacancy: filled, offer: o, offers: [o], now: at(12) })).toEqual({ ok: false, reason: 'VACANCY_GONE' });
  });
});

// ── 5. 연쇄 당김 금지 ────────────────────────────────────
describe('연쇄 당김 금지', () => {
  const later = res({ startAt: at(21), endAt: at(22) });
  for (const reason of ['PULLED_FORWARD', 'RANK_MOVED'] as const) {
    it(`${reason} 공실은 당김 후보가 있어도 당김을 건너뛰고 타임딜로 간다`, () => {
      const v = vac({ startAt: at(19), endAt: at(20), reason });
      expect(decideVacancy(input(v, { reservations: [later] }))).toEqual({ type: 'TIMEDEAL' });
    });
    it(`${reason} 공실도 1·2순위 대기자에게는 제안한다`, () => {
      const v = vac({ startAt: at(19), endAt: at(20), reason });
      const w = wait({ startAt: at(19), endAt: at(20) });
      expect(decideVacancy(input(v, { waitlists: [w], reservations: [later] }))).toMatchObject({ kind: 'WAITLIST' });
    });
  }
  it('pullUsed 공실(이미 당김이 성사된 공실의 나머지)은 다시 당기지 않는다', () => {
    const v = vac({ startAt: at(16), endAt: at(17), reason: 'CUSTOMER_CANCEL', pullUsed: true, stage: 'PULL' });
    expect(decideVacancy(input(v, { reservations: [later] }))).toEqual({ type: 'TIMEDEAL' });
  });
  it('당김 설정이 꺼져 있으면 당김하지 않는다', () => {
    const v = vac({ stage: 'PULL' });
    expect(decideVacancy(input(v, { reservations: [later], settings: { ...S, pullEnabled: false } }))).toEqual({ type: 'TIMEDEAL' });
  });
});

// ── 6. 당김 조건 경계값 ──────────────────────────────────
describe('당김 후보 조건 경계값', () => {
  it('이용 시간 = 공실 길이면 후보, 초과면 아니다', () => {
    const v = vac({ startAt: at(15), endAt: at(17) }); // 2시간 공실
    expect(isPullCandidate(v, res({ startAt: at(19), endAt: at(21) }), at(12), S)).toBe(true);
    expect(isPullCandidate(v, res({ startAt: at(19), endAt: at(22) }), at(12), S)).toBe(false);
  });
  it('공실 시작까지 정확히 60분이면 후보, 59분이면 아니다', () => {
    const v = vac({ startAt: at(15), endAt: at(16) });
    const r = res({ startAt: at(19), endAt: at(20) });
    expect(isPullCandidate(v, r, at(14), S)).toBe(true);
    expect(isPullCandidate(v, r, at(14, 1), S)).toBe(false);
  });
  it('비게 될 뒷 슬롯이 정확히 N(3)시간 뒤면 후보, 1분 모자라면 아니다', () => {
    const v = vac({ startAt: at(14), endAt: at(15) }); // 리드타임은 두 경우 모두 충분(2h, 1h59m)
    const r = res({ startAt: at(15), endAt: at(16) });
    expect(isPullCandidate(v, r, at(12), S)).toBe(true);
    expect(isPullCandidate(v, r, at(12, 1), S)).toBe(false);
  });
  it('다른 룸, 다른 날, 앞타임, 취소된 예약은 후보가 아니다', () => {
    const v = vac({ startAt: at(15), endAt: at(17) });
    expect(isPullCandidate(v, res({ resourceId: 2 }), at(12), S)).toBe(false);
    expect(isPullCandidate(v, res({ startAt: at(19, 0, 1), endAt: at(20, 0, 1) }), at(12), S)).toBe(false);
    expect(isPullCandidate(vac({ startAt: at(20), endAt: at(21) }), res({ startAt: at(19), endAt: at(20) }), at(12), S)).toBe(false);
    expect(isPullCandidate(v, res({ status: 'CANCELLED' }), at(12), S)).toBe(false);
  });
  it('가까운 뒷타임부터 제안한다', () => {
    const far = res({ startAt: at(21), endAt: at(22) });
    const near = res({ startAt: at(19), endAt: at(20) });
    expect(decideVacancy(input(vac({ stage: 'PULL' }), { reservations: [far, near] }))).toMatchObject({ reservationId: near.id });
  });
});

// ── 7. 예약·대기 제한 ────────────────────────────────────
describe('예약 제한', () => {
  it('노쇼 누적이 한도(3)에 도달하면 예약을 거부한다', () => {
    expect(canReserve({ noShowCount: 2, activeReservations: 0 }, S)).toEqual({ ok: true });
    expect(canReserve({ noShowCount: 3, activeReservations: 0 }, S)).toEqual({ ok: false, reason: 'NO_SHOW_LIMIT' });
  });
  it('전화번호당 동시 예약 3개, 대기 3개까지만 허용한다', () => {
    expect(canReserve({ noShowCount: 0, activeReservations: 3 }, S)).toEqual({ ok: false, reason: 'TOO_MANY_RESERVATIONS' });
    expect(canWaitlist({ noShowCount: 0, activeWaitGroups: 2 }, S)).toEqual({ ok: true });
    expect(canWaitlist({ noShowCount: 0, activeWaitGroups: 3 }, S)).toEqual({ ok: false, reason: 'TOO_MANY_WAITLISTS' });
    expect(canWaitlist({ noShowCount: 3, activeWaitGroups: 0 }, S)).toEqual({ ok: false, reason: 'NO_SHOW_LIMIT' });
  });
  it('대기 처리 중인 공실 칸은 일반 예약할 수 없고, 타임딜 공실 칸은 예약하면 채워진다', () => {
    const inProcess = vac({ startAt: at(15), endAt: at(16), stage: 'RANK1' });
    expect(planBooking({ resourceId: 1, startAt: at(15), endAt: at(16) }, [inProcess])).toEqual({ ok: false, reason: 'IN_PROCESS' });
    const deal = vac({ startAt: at(15), endAt: at(18), stage: 'TIMEDEAL' });
    const p = planBooking({ resourceId: 1, startAt: at(16), endAt: at(17) }, [deal]);
    expect(p).toEqual({
      ok: true,
      fills: [{ vacancyId: deal.id, startAt: at(16), endAt: at(17), children: [
        expect.objectContaining({ startAt: at(15), endAt: at(16), stage: 'TIMEDEAL' }),
        expect.objectContaining({ startAt: at(17), endAt: at(18), stage: 'TIMEDEAL' }),
      ] }],
    });
  });
});

// ── 8. 재확인 · 노쇼 · 체크인 · QR ──────────────────────
describe('재확인', () => {
  const r = res({ startAt: at(16), endAt: at(17), createdAt: at(10, 0, -3) });
  it('전날 20시에 1차, 시작 2시간 전에 2차 문자를 보낸다', () => {
    expect(reconfirmAction(r, at(19, 59, -1), S)).toBeNull();
    expect(reconfirmAction(r, at(20, 0, -1), S)).toBe('SEND1');
    expect(reconfirmAction({ ...r, reconfirmSent: 1 }, at(14), S)).toBe('SEND2');
  });
  it('마감(시작 90분 전)까지 무응답이면 자동 취소한다', () => {
    expect(reconfirmAction({ ...r, reconfirmSent: 2 }, at(14, 29), S)).toBeNull();
    expect(reconfirmAction({ ...r, reconfirmSent: 2 }, at(14, 30), S)).toBe('CANCEL');
  });
  it('응답했으면 취소하지 않고, 문자를 받은 적 없는 예약은 재확인을 생략한다', () => {
    expect(reconfirmAction({ ...r, reconfirmSent: 2, reconfirmed: true }, at(14, 30), S)).toBeNull();
    const late = res({ startAt: at(16), endAt: at(17), createdAt: at(14, 10) });
    expect(reconfirmAction(late, at(14, 30), S)).toBe('SKIP');
  });
});

describe('노쇼 판정', () => {
  const r = res({ startAt: at(13), endAt: at(14) });
  it('시작 후 15분까지 체크인이 없으면 노쇼', () => {
    expect(noShowDue(r, at(13, 14), S)).toBe(false);
    expect(noShowDue(r, at(13, 15), S)).toBe(true);
    expect(noShowDue({ ...r, status: 'CHECKED_IN' }, at(13, 30), S)).toBe(false);
  });
});

describe('체크인', () => {
  const r = res({ startAt: at(13), endAt: at(14) });
  it('시작 ±15분 안이면 허용', () => {
    expect(checkinCheck(r, at(12, 45), S)).toEqual({ ok: true });
    expect(checkinCheck(r, at(13, 14), S)).toEqual({ ok: true });
  });
  it('시작 ±15분 밖이면 거부', () => {
    expect(checkinCheck(r, at(12, 44), S)).toEqual({ ok: false, reason: 'TOO_EARLY' });
    expect(checkinCheck(r, at(13, 15), S)).toEqual({ ok: false, reason: 'TOO_LATE' });
  });
  it('이미 체크인했거나 취소된 예약은 거부', () => {
    expect(checkinCheck({ ...r, status: 'CHECKED_IN' }, at(13), S)).toEqual({ ok: false, reason: 'NOT_ACTIVE' });
  });
});

describe('QR 토큰', () => {
  const secret = 'test-secret';
  it('발급 직후와 다음 30초 구간까지는 유효하다', () => {
    const t = makeQrToken(1, at(13), secret);
    expect(verifyQrToken(t, at(13), secret)).toEqual({ ok: true, storeId: 1 });
    expect(verifyQrToken(t, at(13) + 59_999, secret)).toEqual({ ok: true, storeId: 1 });
  });
  it('갱신 주기가 두 번 지난 토큰은 만료로 거부한다', () => {
    const t = makeQrToken(1, at(13), secret);
    expect(verifyQrToken(t, at(13) + 60_000, secret)).toEqual({ ok: false, reason: 'EXPIRED' });
  });
  it('위조·변조된 토큰은 거부한다', () => {
    const t = makeQrToken(1, at(13), secret);
    expect(verifyQrToken(t.replace(/^1\./, '2.'), at(13), secret)).toEqual({ ok: false, reason: 'INVALID' });
    expect(verifyQrToken('garbage', at(13), secret)).toEqual({ ok: false, reason: 'INVALID' });
    expect(verifyQrToken(makeQrToken(1, at(13), 'other'), at(13), secret)).toEqual({ ok: false, reason: 'INVALID' });
  });
});

describe('다음 이벤트 시각(데모 시계 점프)', () => {
  it('재확인 발송·마감, 노쇼 판정, 공실 만료 중 가장 이른 미래 시각을 고른다', () => {
    const r = res({ startAt: at(16), endAt: at(17), createdAt: at(10, 0, -3) });
    const base = { offers: [], vacancies: [], reservations: [r], settings: S };
    expect(nextEventAt({ ...base, now: at(12, 0, -1) })).toBe(at(20, 0, -1)); // 전날 20시 1차 문자
    expect(nextEventAt({ ...base, now: at(12), reservations: [{ ...r, reconfirmSent: 1 }] })).toBe(at(14)); // 2차
    expect(nextEventAt({ ...base, now: at(14), reservations: [{ ...r, reconfirmSent: 2 }] })).toBe(at(14, 30)); // 마감
    expect(nextEventAt({ ...base, now: at(14), reservations: [{ ...r, reconfirmed: true }] })).toBe(at(16, 15)); // 노쇼
    expect(nextEventAt({ ...base, now: at(12), reservations: [], vacancies: [vac({ endAt: at(16) })] })).toBe(at(16));
    expect(nextEventAt({ ...base, now: at(18) })).toBeNull();
  });
  it('재확인을 끄면 재확인 이벤트가 없다', () => {
    const r = res({ startAt: at(16), endAt: at(17) });
    expect(reconfirmAction(r, at(14), { ...S, reconfirmEnabled: false })).toBeNull();
  });
});
