// 화면용 조회 모델. 쓰기는 하지 않는다(호출 전에 sync로 엔진을 따라잡게 한다).
import type { Db } from '../db';
import { HOUR, MIN, makeQrToken, type Ms } from '../engine';
import { DAY, kstDayStart } from '../engine/time';
import { monthlyBill } from '../engine/billing';
import { customerLabel } from '../format';
import { clockState } from './clock';
import {
  findOffers,
  findReservations,
  findVacancies,
  findWaitlists,
  getCustomer,
  getCustomerByPhone,
  getResource,
  getResources,
  getStoreById,
  getStores,
  getVacancy,
  qrSecret,
  type ReservationRow,
  type Store,
} from './repo';
import { nextEngineEvent } from './runner';

export type CellState = 'past' | 'free' | 'held' | 'processing' | 'timedeal' | 'closed';

/** 고객 슬롯 격자: 룸 × 영업시간(1시간 칸) */
export function slotGrid(db: Db, store: Store, day: Ms, now: Ms) {
  const resources = getResources(db, store.id);
  const hours = Array.from({ length: store.closeHour - store.openHour }, (_, i) => store.openHour + i);
  const holds = db.prepare(
    `SELECT h.resource_id r, h.slot_start t FROM slot_hold h JOIN resource x ON x.id = h.resource_id
     WHERE x.store_id = ? AND h.slot_start >= ? AND h.slot_start < ?`,
  ).all(store.id, day, day + DAY) as { r: number; t: number }[];
  const held = new Set(holds.map((h) => `${h.r}:${h.t}`));
  const vac = findVacancies(db, "store_id = ? AND status = 'OPEN' AND end_at > ? AND start_at < ?", [store.id, day, day + DAY]);
  return {
    hours,
    rows: resources.map((r) => ({
      resource: r,
      cells: hours.map((h) => {
        const t = day + h * HOUR;
        const v = vac.find((x) => x.resourceId === r.id && x.startAt < t + HOUR && x.endAt > t);
        let state: CellState;
        if (t + HOUR <= now) state = 'past';
        else if (v) state = v.stage === 'TIMEDEAL' ? 'timedeal' : 'processing';
        else if (held.has(`${r.id}:${t}`)) state = 'held';
        else if (t < now) state = 'past';
        else state = 'free';
        return { startAt: t, state, vacancyId: v?.id ?? null };
      }),
    })),
  };
}

/** 타임딜: 공실로 남은 구간(지금 이후) */
export function timedeals(db: Db, store: Store, now: Ms) {
  return findVacancies(db, "store_id = ? AND status = 'OPEN' AND stage = 'TIMEDEAL' AND end_at > ?", [store.id, now])
    .map((v) => ({
      ...v,
      effectiveStart: Math.max(v.startAt, Math.ceil(now / (5 * MIN)) * 5 * MIN),
      resourceName: getResource(db, v.resourceId)?.name ?? '',
    }))
    .filter((v) => v.endAt - v.effectiveStart >= 15 * MIN);
}

export function offerView(db: Db, token: string, now: Ms) {
  const o = findOffers(db, 'o.token = ?', [token])[0];
  if (!o) return null;
  const v = getVacancy(db, o.vacancyId)!;
  const store = getStoreById(db, v.storeId)!;
  const customer = getCustomer(db, o.customerId);
  let target: { resourceName: string; startAt: Ms; endAt: Ms };
  let from: { resourceName: string; startAt: Ms; endAt: Ms } | null = null;
  if (o.kind === 'WAITLIST') {
    const w = findWaitlists(db, 'id = ?', [o.waitlistId])[0];
    target = { resourceName: getResource(db, w.resourceId)!.name, startAt: w.startAt, endAt: w.endAt };
    if (w.sourceReservationId) {
      const s = findReservations(db, 'r.id = ?', [w.sourceReservationId])[0];
      from = { resourceName: getResource(db, s.resourceId)!.name, startAt: s.movedFromStart && s.status !== 'MOVED' ? s.startAt : s.startAt, endAt: s.endAt };
    }
  } else {
    const r = findReservations(db, 'r.id = ?', [o.reservationId])[0];
    const dur = r.endAt - r.startAt;
    const origStart = o.status === 'ACCEPTED' && r.movedFromStart ? r.movedFromStart : r.startAt;
    from = { resourceName: getResource(db, r.resourceId)!.name, startAt: origStart, endAt: origStart + dur };
    target = { resourceName: getResource(db, v.resourceId)!.name, startAt: v.startAt, endAt: v.startAt + dur };
  }
  // 화면 상태: 대기 중 / 확정 / 만료 / 선점(다른 분이 먼저) / 넘김
  let state: 'PENDING' | 'ACCEPTED' | 'EXPIRED' | 'TAKEN' | 'DECLINED';
  if (o.status === 'PENDING' && now >= o.expiresAt) state = 'EXPIRED';
  else if (o.status === 'PENDING') state = v.status === 'OPEN' ? 'PENDING' : 'TAKEN';
  else if (o.status === 'VOID') state = 'TAKEN';
  else state = o.status as 'ACCEPTED' | 'EXPIRED' | 'DECLINED';
  return { offer: o, state, store, customer, target, from, remainingMs: Math.max(0, o.expiresAt - now) };
}

export function reconfirmView(db: Db, token: string) {
  const r = findReservations(db, 'r.reconfirm_token = ?', [token])[0];
  if (!r) return null;
  return {
    reservation: r,
    store: getStoreById(db, r.storeId)!,
    resourceName: getResource(db, r.resourceId)!.name,
    customer: getCustomer(db, r.customerId),
  };
}

export function myPage(db: Db, phone: string, now: Ms) {
  const c = getCustomerByPhone(db, phone);
  if (!c) return { customer: null, reservations: [], waitlists: [] };
  const withNames = (r: ReservationRow) => ({ ...r, resourceName: getResource(db, r.resourceId)!.name, store: getStoreById(db, r.storeId)! });
  return {
    customer: c,
    reservations: findReservations(db, 'r.customer_id = ? AND r.end_at > ?', [c.id, now - 6 * HOUR]).map(withNames),
    waitlists: findWaitlists(db, "customer_id = ? AND status = 'ACTIVE'", [c.id]).map((w) => ({
      ...w, resourceName: getResource(db, w.resourceId)!.name, store: getStoreById(db, w.storeId)!,
    })),
  };
}

const reservationStatusLabel = (r: ReservationRow) => {
  if (r.status === 'CONFIRMED') return r.reconfirmSent > 0 && !r.reconfirmed ? '재확인 대기' : '예약';
  return { CHECKED_IN: '체크인 완료', NO_SHOW: '노쇼', CANCELLED: '취소', MOVED: '변경됨', NOSHOW_REVOKED: '노쇼 취소됨' }[r.status] ?? r.status;
};

/** 이번 달(KST) 칸칸 요금: 순증·이용 완료 예약만, 회복 매출 10% 이하, 매장별 월 상한 */
export function billingSummary(db: Db, store: Store, now: Ms) {
  const kst = new Date(now + 9 * HOUR);
  const monthStart = Date.UTC(kst.getUTCFullYear(), kst.getUTCMonth(), 1) - 9 * HOUR;
  const monthEnd = Date.UTC(kst.getUTCFullYear(), kst.getUTCMonth() + 1, 1) - 9 * HOUR;
  const items = findReservations(db, 'r.store_id = ? AND r.start_at >= ? AND r.start_at < ?', [store.id, monthStart, monthEnd]);
  return monthlyBill(items, store.vertical.hourlyPrice, getResources(db, store.id).length, now);
}

/** 사장님 대시보드 */
export function ownerDashboard(db: Db, store: Store, now: Ms) {
  const day = kstDayStart(now);
  const resources = getResources(db, store.id);
  const label = (customerId: number) => {
    const c = getCustomer(db, customerId);
    return { label: customerLabel(c.name, c.phone), noShowCount: c.noShowCount };
  };
  const todays = findReservations(db, 'r.store_id = ? AND r.start_at < ? AND r.end_at > ?', [store.id, day + DAY, day]);
  const vacToday = findVacancies(db, "store_id = ? AND start_at < ? AND end_at > ? AND status IN ('OPEN','FILLED')", [store.id, day + DAY, day]);

  const timeline = resources.map((res) => ({
    resource: res,
    items: [
      ...todays
        .filter((r) => r.resourceId === res.id && r.status !== 'MOVED')
        .map((r) => ({
          kind: 'reservation' as const, id: r.id, startAt: r.startAt, endAt: r.endAt, status: r.status,
          statusLabel: reservationStatusLabel(r), ...label(r.customerId), menu: r.menu, partySize: r.partySize,
          discountPct: r.discountPct, source: r.source, movedFromStart: r.movedFromStart,
        })),
      ...vacToday
        .filter((v) => v.resourceId === res.id && v.status === 'OPEN')
        .map((v) => ({ kind: 'vacancy' as const, id: v.id, startAt: Math.max(v.startAt, day), endAt: v.endAt, reason: v.reason, stage: v.stage })),
    ].sort((a, b) => a.startAt - b.startAt),
  }));

  const openVacancies = findVacancies(db, "store_id = ? AND status = 'OPEN' AND end_at > ?", [store.id, now]).map((v) => ({
    ...v, resourceName: resources.find((r) => r.id === v.resourceId)?.name ?? '',
  }));
  const pendingOffers = findOffers(db, "v.store_id = ? AND o.status = 'PENDING'", [store.id]).map((o) => {
    const v = getVacancy(db, o.vacancyId)!;
    return { ...o, ...label(o.customerId), resourceName: getResource(db, v.resourceId)!.name, vacancy: v };
  });
  const discountTargets = findReservations(db, "r.store_id = ? AND r.discount_pct > 0 AND r.status IN ('CONFIRMED','CHECKED_IN') AND r.end_at > ?", [store.id, day])
    .map((r) => ({ ...r, ...label(r.customerId), resourceName: getResource(db, r.resourceId)!.name }));
  const noShowCustomers = db.prepare(
    `SELECT c.id, c.name, c.phone, c.no_show_count noShowCount, MAX(r.start_at) lastNoShow
     FROM customer c LEFT JOIN reservation r ON r.customer_id = c.id AND r.status = 'NO_SHOW'
     WHERE c.no_show_count > 0 GROUP BY c.id ORDER BY c.no_show_count DESC, c.id`,
  ).all() as { id: number; name: string; phone: string; noShowCount: number; lastNoShow: number | null }[];

  // 이번 주(월요일 00:00 KST부터)
  const dow = (new Date(day + 9 * HOUR).getUTCDay() + 6) % 7;
  const weekStart = day - dow * DAY;
  const roots = db.prepare(
    `SELECT v.root_id root, MAX(CASE WHEN v.status = 'FILLED' THEN 1 ELSE 0 END) filled, SUM(v.filled_minutes) minutes, r.created_at createdAt
     FROM vacancy v JOIN vacancy r ON r.id = v.root_id
     WHERE v.store_id = ? AND r.store_id = ? AND r.parent_id IS NULL AND r.created_at >= ?
     GROUP BY v.root_id`,
  ).all(store.id, store.id, weekStart) as { root: number; filled: number; minutes: number; createdAt: number }[];
  const stats = {
    vacancies: roots.length,
    filled: roots.filter((r) => r.filled).length,
    recoveredHours: Math.round((roots.reduce((s, r) => s + (r.minutes ?? 0), 0) / 60) * 10) / 10,
  };
  // 요일별(월~일) 공실 발생과 그중 다시 채운 건수. 오늘 이후 요일은 null(아직 오지 않음)
  const week = ['월', '화', '수', '목', '금', '토', '일'].map((label, i) => {
    const from = weekStart + i * DAY;
    const inDay = roots.filter((r) => r.createdAt >= from && r.createdAt < from + DAY);
    const future = from > day;
    return { label, vacancies: future ? null : inDay.length, filled: future ? null : inDay.filter((r) => r.filled).length, today: from === day };
  });

  const log = db.prepare('SELECT at, kind, text FROM event_log WHERE store_id = ? ORDER BY id DESC LIMIT 30').all(store.id) as { at: number; kind: string; text: string }[];
  return { resources, timeline, openVacancies, pendingOffers, discountTargets, noShowCustomers, stats, week, log, day, bill: billingSummary(db, store, now) };
}

export function demoPanel(db: Db) {
  const clock = clockState(db);
  return {
    clock,
    nextEvent: nextEngineEvent(db, clock.now),
    stores: getStores(db),
    messages: db.prepare('SELECT id, store_id storeId, phone, kind, body, link, sent_at sentAt FROM message ORDER BY sent_at DESC, id DESC LIMIT 200').all() as {
      id: number; storeId: number | null; phone: string; kind: string; body: string; link: string | null; sentAt: number;
    }[],
  };
}

export function qrView(db: Db, storeId: number, now: Ms) {
  const store = getStoreById(db, storeId);
  if (!store) return null;
  return { store, token: makeQrToken(storeId, now, qrSecret(db)), now };
}
