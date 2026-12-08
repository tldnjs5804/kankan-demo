// 예약 제한, 재확인, 노쇼, 체크인, 다음 이벤트 시각 계산 (순수 함수)
import { DAY, kstDayStart } from './time';
import { HOUR, MIN, type Check, type Ms, type Offer, type Reservation, type Settings, type Vacancy } from './types';

export function canReserve(
  c: { noShowCount: number; activeReservations: number },
  s: Settings,
): Check<'NO_SHOW_LIMIT' | 'TOO_MANY_RESERVATIONS'> {
  if (c.noShowCount >= s.noShowLimit) return { ok: false, reason: 'NO_SHOW_LIMIT' };
  if (c.activeReservations >= s.maxActiveReservations) return { ok: false, reason: 'TOO_MANY_RESERVATIONS' };
  return { ok: true };
}

export function canWaitlist(
  c: { noShowCount: number; activeWaitGroups: number },
  s: Settings,
): Check<'NO_SHOW_LIMIT' | 'TOO_MANY_WAITLISTS'> {
  if (c.noShowCount >= s.noShowLimit) return { ok: false, reason: 'NO_SHOW_LIMIT' };
  if (c.activeWaitGroups >= s.maxActiveWaitlists) return { ok: false, reason: 'TOO_MANY_WAITLISTS' };
  return { ok: true };
}

export function reconfirmSchedule(r: Reservation, s: Settings) {
  return {
    firstAt: kstDayStart(r.startAt) - DAY + s.reconfirmDayBeforeHour * HOUR,
    secondAt: r.startAt - s.reconfirmHoursBefore * HOUR,
    deadlineAt: r.startAt - s.reconfirmDeadlineMinutes * MIN,
  };
}

const reconfirmEligible = (r: Reservation, s: Settings) =>
  s.reconfirmEnabled && r.status === 'CONFIRMED' && !r.reconfirmed;

/**
 * 재확인 단계: SEND1(전날) → SEND2(시작 N시간 전) → 마감 시 CANCEL.
 * 해당 시점 이후에 만든 예약은 그 문자를 건너뛴다. 한 번도 문자를 받지 못한 예약은 마감에 SKIP(재확인 생략).
 */
export function reconfirmAction(r: Reservation, now: Ms, s: Settings): 'SEND1' | 'SEND2' | 'CANCEL' | 'SKIP' | null {
  if (!reconfirmEligible(r, s)) return null;
  const { firstAt, secondAt, deadlineAt } = reconfirmSchedule(r, s);
  if (now >= deadlineAt) return r.reconfirmSent > 0 ? 'CANCEL' : 'SKIP';
  if (now >= secondAt && r.reconfirmSent < 2 && r.createdAt < secondAt) return 'SEND2';
  if (now >= firstAt && now < secondAt && r.reconfirmSent < 1 && r.createdAt < firstAt) return 'SEND1';
  return null;
}

function nextReconfirmAt(r: Reservation, now: Ms, s: Settings): Ms | null {
  if (!reconfirmEligible(r, s)) return null;
  const { firstAt, secondAt, deadlineAt } = reconfirmSchedule(r, s);
  const times = [deadlineAt];
  if (r.reconfirmSent < 1 && r.createdAt < firstAt) times.push(firstAt);
  if (r.reconfirmSent < 2 && r.createdAt < secondAt) times.push(secondAt);
  const future = times.filter((t) => t > now);
  return future.length ? Math.min(...future) : null;
}

export const noShowAt = (r: Reservation, s: Settings): Ms => r.startAt + s.noShowMinutes * MIN;
export const noShowDue = (r: Reservation, now: Ms, s: Settings): boolean =>
  r.status === 'CONFIRMED' && now >= noShowAt(r, s);

/** 체크인 허용: 시작 −N분 이상, 시작 +N분 미만 (노쇼 판정 시각과 같은 순간은 거부) */
export function checkinCheck(r: Reservation, now: Ms, s: Settings): Check<'TOO_EARLY' | 'TOO_LATE' | 'NOT_ACTIVE'> {
  if (r.status !== 'CONFIRMED') return { ok: false, reason: 'NOT_ACTIVE' };
  const w = s.checkinWindowMinutes * MIN;
  if (now < r.startAt - w) return { ok: false, reason: 'TOO_EARLY' };
  if (now >= r.startAt + w) return { ok: false, reason: 'TOO_LATE' };
  return { ok: true };
}

/** 데모 시계 "다음 이벤트로 점프"용: now 이후 가장 가까운 엔진 이벤트 시각 */
export function nextEventAt(i: {
  now: Ms;
  offers: Offer[];
  vacancies: Vacancy[];
  reservations: Reservation[];
  settings: Settings;
}): Ms | null {
  const { now, settings: s } = i;
  const times: Ms[] = [];
  for (const o of i.offers) if (o.status === 'PENDING') times.push(o.expiresAt);
  for (const v of i.vacancies) if (v.status === 'OPEN') times.push(v.endAt);
  for (const r of i.reservations) {
    if (r.status !== 'CONFIRMED') continue;
    times.push(noShowAt(r, s));
    const rc = nextReconfirmAt(r, now, s);
    if (rc !== null) times.push(rc);
  }
  const future = times.filter((t) => t > now);
  return future.length ? Math.min(...future) : null;
}
