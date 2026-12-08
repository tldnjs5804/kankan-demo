// 고객·사장님 액션. 모든 쓰기는 IMMEDIATE 트랜잭션 안에서 하고, 끝나면 엔진을 한 번 돌린다.
import type { Db } from '../db';
import {
  HOUR,
  MIN,
  canReserve,
  canWaitlist,
  checkinCheck,
  planAccept,
  planBooking,
  verifyQrToken,
  type Ms,
  type ReservationSource,
  type Settings,
} from '../engine';
import { kstDayStart, overlaps } from '../engine/time';
import type { Fill } from '../engine/vacancy';
import { customerLabel, fmtRange, fmtTime, isValidPhone, normalizePhone } from '../format';
import { DomainError } from './errors';
import {
  engineState,
  findOffers,
  findReservations,
  findVacancies,
  findWaitlists,
  getCustomer,
  getCustomerByPhone,
  getReservation,
  getResource,
  getStoreById,
  getVacancy,
  holdSlots,
  insertVacancy,
  logEvent,
  newToken,
  qrSecret,
  releaseHolds,
  requireStore,
  sendMessage,
  upsertCustomer,
  type Customer,
  type Store,
} from './repo';
import { releaseReservation, runEngineAt, sync } from './runner';

export const DEMO_CODE = '123456';

export function verifyCode(code: string) {
  if (code.trim() !== DEMO_CODE) throw new DomainError('인증번호가 맞지 않아요. (데모 인증번호: 123456)');
}
export function requirePhone(raw: string): string {
  const p = normalizePhone(raw);
  if (!isValidPhone(p)) throw new DomainError('휴대폰 번호를 정확히 입력해 주세요.');
  return p;
}
const requireName = (raw: string) => {
  const n = raw.trim();
  if (!n || n.length > 20) throw new DomainError('이름을 입력해 주세요.');
  return n;
};

const activeReservationCount = (db: Db, customerId: number, now: Ms) =>
  (db.prepare("SELECT COUNT(*) n FROM reservation WHERE customer_id = ? AND status IN ('CONFIRMED','CHECKED_IN') AND end_at > ?")
    .get(customerId, now) as { n: number }).n;
const activeWaitGroups = (db: Db, customerId: number) =>
  (db.prepare("SELECT COUNT(DISTINCT group_id) n FROM waitlist WHERE customer_id = ? AND status = 'ACTIVE'").get(customerId) as { n: number }).n;

const LIMIT_MSG: Record<string, (s: Settings) => string> = {
  NO_SHOW_LIMIT: (s) => `노쇼가 ${s.noShowLimit}회 누적되어 예약이 제한된 번호예요. 매장에 문의해 주세요.`,
  TOO_MANY_RESERVATIONS: (s) => `한 번호로 동시에 ${s.maxActiveReservations}건까지만 예약할 수 있어요.`,
  TOO_MANY_WAITLISTS: (s) => `한 번호로 동시에 ${s.maxActiveWaitlists}건까지만 대기할 수 있어요.`,
};

function assertCanReserve(db: Db, store: Store, c: Customer, now: Ms) {
  const chk = canReserve({ noShowCount: c.noShowCount, activeReservations: activeReservationCount(db, c.id, now) }, store.settings);
  if (!chk.ok) throw new DomainError(LIMIT_MSG[chk.reason](store.settings), chk.reason);
}

/** 업종별 이용 시간 결정: 미용실은 시술 메뉴, 그 외는 시간 선택 */
function resolveHours(store: Store, input: { hours?: number; menu?: string | null }): { hours: number; menu: string | null } {
  const v = store.vertical;
  if (v.menus) {
    const m = v.menus.find((x) => x.name === input.menu);
    if (!m) throw new DomainError('시술 메뉴를 골라 주세요.');
    return { hours: m.hours, menu: m.name };
  }
  const h = Number(input.hours);
  if (!v.durations.includes(h)) throw new DomainError(`${v.usageLabel} 시간을 골라 주세요.`);
  return { hours: h, menu: null };
}

/** 식당: 인원수 필수, 테이블 수용 인원 이하 */
function resolveParty(db: Db, store: Store, resourceId: number, partySize?: number | null): number | null {
  if (!store.vertical.partySize) return null;
  const n = Number(partySize);
  if (!Number.isInteger(n) || n < 1) throw new DomainError('인원수를 입력해 주세요.');
  const r = getResource(db, resourceId);
  if (r?.capacity && n > r.capacity) throw new DomainError(`${r.name}은 최대 ${r.capacity}명까지 앉을 수 있어요.`);
  return n;
}

function assertResource(db: Db, store: Store, resourceId: number) {
  const r = getResource(db, resourceId);
  if (!r || r.storeId !== store.id) throw new DomainError(`${store.vertical.resourceLabel}을(를) 찾을 수 없어요.`);
  return r;
}

function assertOpenHours(store: Store, startAt: Ms, endAt: Ms) {
  const day = kstDayStart(startAt);
  if (startAt < day + store.openHour * HOUR || endAt > day + store.closeHour * HOUR) {
    throw new DomainError(`영업시간(${store.openHour}:00~${store.closeHour}:00) 안에서만 예약할 수 있어요.`);
  }
}

function applyFill(db: Db, storeId: number, fill: Fill, filledBy: string, now: Ms) {
  const parent = getVacancy(db, fill.vacancyId)!;
  db.prepare("UPDATE vacancy SET status = 'FILLED', filled_by = ?, filled_minutes = ?, closed_at = ? WHERE id = ? AND status = 'OPEN'")
    .run(filledBy, Math.round((fill.endAt - fill.startAt) / MIN), now, fill.vacancyId);
  for (const ch of fill.children) {
    insertVacancy(db, storeId, ch, { now, parentId: parent.id, rootId: parent.rootId ?? parent.id, sourceReservationId: parent.sourceReservationId });
  }
}

interface BookingInput {
  resourceId: number;
  startAt: Ms;
  endAt: Ms;
  source: ReservationSource;
  menu: string | null;
  partySize: number | null;
}

/** 예약 생성 공통: 공실 충돌 확인 → 예약 행 → 칸 확보(UNIQUE) → 타임딜 공실 채움 */
function createReservation(db: Db, store: Store, c: Customer, b: BookingInput, now: Ms): number {
  const plan = planBooking({ resourceId: b.resourceId, startAt: b.startAt, endAt: b.endAt }, findVacancies(db, "store_id = ? AND status = 'OPEN'", [store.id]));
  if (!plan.ok) throw new DomainError('지금 대기자에게 먼저 안내 중인 시간이에요. 대기 등록을 해 주세요.', 'IN_PROCESS');
  const info = db.prepare(
    `INSERT INTO reservation (store_id, customer_id, resource_id, start_at, end_at, status, source, menu, party_size,
       reconfirm_token, created_at) VALUES (?, ?, ?, ?, ?, 'CONFIRMED', ?, ?, ?, ?, ?)`,
  ).run(store.id, c.id, b.resourceId, b.startAt, b.endAt, b.source, b.menu, b.partySize, newToken(), now);
  const id = Number(info.lastInsertRowid);
  holdSlots(db, id, b.resourceId, b.startAt, b.endAt);
  for (const f of plan.fills) applyFill(db, store.id, f, b.source === 'TIMEDEAL' ? 'TIMEDEAL' : 'DIRECT', now);
  return id;
}

const confirmBody = (db: Db, store: Store, resourceId: number, s: Ms, e: Ms, extra = '') =>
  `[${store.name}] 예약이 확정되었어요. ${getResource(db, resourceId)?.name} ${fmtRange(s, e)}${extra}`;

// ───────────── 고객 ─────────────

export function bookSlot(
  db: Db,
  input: { storeSlug: string; resourceId: number; startAt: Ms; hours?: number; menu?: string | null; partySize?: number | null; name: string; phone: string; code: string },
) {
  const now = sync(db);
  const store = requireStore(db, input.storeSlug);
  verifyCode(input.code);
  const phone = requirePhone(input.phone);
  const name = requireName(input.name);
  assertResource(db, store, input.resourceId);
  const { hours, menu } = resolveHours(store, input);
  const startAt = Number(input.startAt);
  const endAt = startAt + hours * HOUR;
  if (startAt < now) throw new DomainError('이미 지난 시간이에요.');
  assertOpenHours(store, startAt, endAt);

  const id = db.transaction(() => {
    const partySize = resolveParty(db, store, input.resourceId, input.partySize);
    const c = upsertCustomer(db, phone, name);
    assertCanReserve(db, store, c, now);
    const rid = createReservation(db, store, c, { resourceId: input.resourceId, startAt, endAt, source: 'DIRECT', menu, partySize }, now);
    sendMessage(db, { storeId: store.id, phone, kind: 'CONFIRM', now, link: `/s/${store.slug}/me`, body: confirmBody(db, store, input.resourceId, startAt, endAt, menu ? ` · ${menu}` : partySize ? ` · ${partySize}명` : '') });
    logEvent(db, store.id, now, 'BOOK', `예약: ${customerLabel(name, phone)} ${getResource(db, input.resourceId)?.name} ${fmtRange(startAt, endAt)}`);
    return rid;
  }).immediate();
  runEngineAt(db, now);
  return { message: '예약이 확정되었어요. 문자함에서 확인할 수 있어요.', data: { reservationId: id } };
}

type Target = { resourceId: number; startAt: Ms };

/**
 * 빈 칸을 예약하면서 마감 칸에 1·2순위 대기를 함께 건다. 한 트랜잭션이라 대기 등록이 실패하면 예약도 남지 않는다.
 * 대기 자리로 옮겨 가면 방금 잡은 예약은 풀리고 RANK_MOVED 공실이 된다(연쇄 당김 금지 대상).
 */
export function bookWithWaitlist(
  db: Db,
  input: Parameters<typeof bookSlot>[1] & { waitlist?: { consent: boolean; rank2: Target } | null },
) {
  const w = input.waitlist;
  if (!w) return bookSlot(db, input);
  const booked = db.transaction(() => {
    const b = bookSlot(db, input);
    registerWaitlist(db, {
      storeSlug: input.storeSlug, name: input.name, phone: input.phone, code: input.code, consent: w.consent,
      hours: input.hours, menu: input.menu, partySize: input.partySize,
      rank2: w.rank2, sourceReservationId: b.data.reservationId,
    });
    return b;
  }).immediate();
  return {
    message: '예약(1순위)이 확정되었고 2순위 대기도 걸어 두었어요. 2순위 자리가 나면 문자로 알려드려요.',
    data: booked.data,
  };
}

/** 타임딜 예약: 공실의 남은 구간(지금 이후)에서 시작한다. */
export function bookTimedeal(
  db: Db,
  input: { vacancyId: number; hours?: number; menu?: string | null; partySize?: number | null; name: string; phone: string; code: string },
) {
  const now = sync(db);
  verifyCode(input.code);
  const phone = requirePhone(input.phone);
  const name = requireName(input.name);
  const v = getVacancy(db, Number(input.vacancyId));
  if (!v || v.status !== 'OPEN' || v.stage !== 'TIMEDEAL' || v.endAt <= now) throw new DomainError('이미 마감된 타임딜이에요.');
  const store = getStoreById(db, v.storeId)!;
  const startAt = Math.max(v.startAt, Math.ceil(now / (5 * MIN)) * 5 * MIN);
  let endAt: Ms;
  let menu: string | null = null;
  if (store.vertical.menus) {
    const r = resolveHours(store, input);
    menu = r.menu;
    endAt = startAt + r.hours * HOUR;
  } else {
    endAt = Math.min(v.endAt, startAt + Math.max(1, Number(input.hours) || 1) * HOUR);
  }
  if (endAt > v.endAt) throw new DomainError('타임딜 남은 시간보다 긴 시술이에요.');

  db.transaction(() => {
    const partySize = resolveParty(db, store, v.resourceId, input.partySize);
    const c = upsertCustomer(db, phone, name);
    assertCanReserve(db, store, c, now);
    createReservation(db, store, c, { resourceId: v.resourceId, startAt, endAt, source: 'TIMEDEAL', menu, partySize }, now);
    sendMessage(db, { storeId: store.id, phone, kind: 'CONFIRM', now, link: `/s/${store.slug}/me`, body: confirmBody(db, store, v.resourceId, startAt, endAt, ' (타임딜)') });
    logEvent(db, store.id, now, 'BOOK', `타임딜 예약: ${customerLabel(name, phone)} ${fmtRange(startAt, endAt)}`);
  }).immediate();
  runEngineAt(db, now);
  return { message: '타임딜 예약이 확정되었어요.' };
}

/** 마감 슬롯 대기 등록(1순위 필수, 2순위 선택). 기존 예약을 옮기려면 sourceReservationId를 준다. */
export function registerWaitlist(
  db: Db,
  input: {
    storeSlug: string; name: string; phone: string; code: string; consent: boolean;
    hours?: number; menu?: string | null; partySize?: number | null;
    rank1?: { resourceId: number; startAt: Ms } | null; rank2?: { resourceId: number; startAt: Ms } | null;
    sourceReservationId?: number | null;
  },
) {
  const now = sync(db);
  const store = requireStore(db, input.storeSlug);
  verifyCode(input.code);
  const phone = requirePhone(input.phone);
  const name = requireName(input.name);
  if (!input.consent) throw new DomainError('자리가 나면 문자로 알려드려야 해서 수신 동의가 필요해요.');
  const { hours, menu } = resolveHours(store, input);
  if (input.rank2 && !input.sourceReservationId) {
    throw new DomainError('마감 칸만 대기할 때는 1순위만 걸 수 있어요. 2순위까지 걸려면 빈 시간을 예약하면서 함께 걸어 주세요.');
  }
  const targets = ([[1, input.rank1], [2, input.rank2]] as const)
    .filter((x): x is readonly [1 | 2, { resourceId: number; startAt: Ms }] => !!x[1])
    .map(([rank, t]) => ({ rank, ...t }));
  if (targets.length === 0) throw new DomainError('대기할 시간을 골라 주세요.');
  if (targets.length === 2 && targets[0].resourceId === targets[1].resourceId && targets[0].startAt === targets[1].startAt) {
    throw new DomainError('1순위와 2순위는 서로 다른 시간이어야 해요.');
  }

  db.transaction(() => {
    const c = upsertCustomer(db, phone, name);
    const chk = canWaitlist({ noShowCount: c.noShowCount, activeWaitGroups: activeWaitGroups(db, c.id) }, store.settings);
    if (!chk.ok) throw new DomainError(LIMIT_MSG[chk.reason](store.settings), chk.reason);
    let src = null;
    if (input.sourceReservationId) {
      src = getReservation(db, Number(input.sourceReservationId));
      if (!src || src.customerId !== c.id || src.storeId !== store.id || src.status !== 'CONFIRMED' || src.startAt <= now) {
        throw new DomainError('옮길 예약을 찾을 수 없어요.');
      }
    } else {
      assertCanReserve(db, store, c, now);
    }
    let groupId = 0;
    targets.forEach((t, i) => {
      assertResource(db, store, t.resourceId);
      const startAt = Number(t.startAt);
      const endAt = startAt + hours * HOUR;
      if (startAt < now) throw new DomainError('이미 지난 시간에는 대기할 수 없어요.');
      assertOpenHours(store, startAt, endAt);
      const partySize = resolveParty(db, store, t.resourceId, input.partySize);
      if (src && overlaps(src, { startAt, endAt }) && src.resourceId === t.resourceId) throw new DomainError('지금 예약과 같은 시간이에요.');
      const held = db.prepare('SELECT COUNT(*) n FROM slot_hold WHERE resource_id = ? AND slot_start >= ? AND slot_start < ?')
        .get(t.resourceId, Math.floor(startAt / HOUR) * HOUR, endAt) as { n: number };
      const inProcess = findVacancies(db, "store_id = ? AND status = 'OPEN' AND stage != 'TIMEDEAL' AND resource_id = ? AND start_at < ? AND end_at > ?", [store.id, t.resourceId, endAt, startAt]);
      if (held.n === 0 && inProcess.length === 0) throw new DomainError(`${t.rank}순위 시간은 지금 바로 예약할 수 있어요. 대기 대신 예약해 주세요.`);
      const info = db.prepare(
        `INSERT INTO waitlist (store_id, customer_id, group_id, rank, resource_id, start_at, end_at, source_reservation_id, status, consent, menu, party_size, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE', 1, ?, ?, ?)`,
      ).run(store.id, c.id, groupId, t.rank, t.resourceId, startAt, endAt, src?.id ?? null, menu, partySize, now);
      if (i === 0) {
        groupId = Number(info.lastInsertRowid);
        db.prepare('UPDATE waitlist SET group_id = ? WHERE id = ?').run(groupId, groupId);
      }
    });
    const desc = targets.map((t) => `${t.rank}순위 ${getResource(db, t.resourceId)?.name} ${fmtRange(t.startAt, t.startAt + hours * HOUR)}`).join(', ');
    sendMessage(db, {
      storeId: store.id, phone, kind: 'WAITLIST', now, link: `/s/${store.slug}/me`,
      body: `[${store.name}] 대기 등록 완료: ${desc}. 자리가 나면 문자로 알려드려요.${src ? ` 옮기게 되면 지금 예약(${getResource(db, src.resourceId)?.name} ${fmtRange(src.startAt, src.endAt)})은 취소돼요.` : ''}`,
    });
    logEvent(db, store.id, now, 'WAITLIST', `대기 등록: ${customerLabel(name, phone)} · ${desc}`);
  }).immediate();
  runEngineAt(db, now);
  return { message: '대기 등록이 완료되었어요. 자리가 나면 문자로 알려드려요.' };
}

export function cancelByCustomer(db: Db, input: { phone: string; reservationId: number }) {
  const now = sync(db);
  const phone = requirePhone(input.phone);
  db.transaction(() => {
    const r = getReservation(db, Number(input.reservationId));
    const c = r ? getCustomer(db, r.customerId) : null;
    if (!r || !c || c.phone !== phone) throw new DomainError('예약을 찾을 수 없어요.');
    if (r.status !== 'CONFIRMED') throw new DomainError('취소할 수 없는 예약이에요.');
    if (r.startAt <= now) throw new DomainError('이미 시작된 예약은 매장에 문의해 주세요.');
    const store = getStoreById(db, r.storeId)!;
    db.prepare("UPDATE reservation SET status = 'CANCELLED', cancel_reason = 'CUSTOMER_CANCEL' WHERE id = ?").run(r.id);
    sendMessage(db, { storeId: store.id, phone, kind: 'CANCEL', now, body: `[${store.name}] ${fmtRange(r.startAt, r.endAt)} 예약이 취소되었어요.` });
    logEvent(db, store.id, now, 'CANCEL', `고객 취소: ${customerLabel(c.name, c.phone)} ${getResource(db, r.resourceId)?.name} ${fmtRange(r.startAt, r.endAt)}`);
    releaseReservation(db, store, r, now, 'CUSTOMER_CANCEL');
  }).immediate();
  runEngineAt(db, now);
  return { message: '예약이 취소되었어요.' };
}

export function cancelWaitlistGroup(db: Db, input: { phone: string; groupId: number }) {
  const now = sync(db);
  const phone = requirePhone(input.phone);
  db.transaction(() => {
    const ws = findWaitlists(db, "group_id = ? AND status = 'ACTIVE'", [Number(input.groupId)]);
    if (!ws.length || getCustomer(db, ws[0].customerId).phone !== phone) throw new DomainError('대기를 찾을 수 없어요.');
    db.prepare("UPDATE waitlist SET status = 'VOIDED' WHERE group_id = ? AND status = 'ACTIVE'").run(Number(input.groupId));
    db.prepare(`UPDATE offer SET status = 'VOID', decided_at = ? WHERE status = 'PENDING' AND waitlist_id IN (${ws.map((w) => w.id).join(',')})`).run(now);
  }).immediate();
  runEngineAt(db, now);
  return { message: '대기를 취소했어요.' };
}

/**
 * 제안 수락. 하나의 IMMEDIATE 트랜잭션에서
 * (1) 엔진으로 규칙 확인 → (2) offer PENDING→ACCEPTED 조건부 UPDATE(changes=1) → (3) 칸 확보(UNIQUE)
 * 순으로 처리하므로 선착순 경합에서 이중 예약이 나지 않는다.
 */
export function acceptOffer(db: Db, token: string) {
  const now = sync(db);
  const result = db.transaction(() => {
    const o = findOffers(db, 'o.token = ?', [token])[0];
    if (!o) throw new DomainError('유효하지 않은 링크예요.', 'NOT_FOUND');
    const v = getVacancy(db, o.vacancyId)!;
    const store = getStoreById(db, v.storeId)!;
    const st = engineState(db, store.id);
    const waitlists = o.waitlistId ? findWaitlists(db, 'id = ? OR group_id = (SELECT group_id FROM waitlist WHERE id = ?) OR (source_reservation_id IS NOT NULL AND source_reservation_id = (SELECT source_reservation_id FROM waitlist WHERE id = ?))', [o.waitlistId, o.waitlistId, o.waitlistId]) : [];
    const plan = planAccept({ offer: o, vacancy: v, waitlists, reservations: st.reservations, offers: findOffers(db, "o.status = 'PENDING'"), now, settings: store.settings });
    if (!plan.ok) {
      const msg = { NOT_PENDING: '이미 처리된 제안이에요.', EXPIRED: '응답 시간이 지나 제안이 만료되었어요.', VACANCY_GONE: '아쉽지만 다른 분이 먼저 확정했어요.', TARGET_GONE: '예약 정보가 바뀌어 확정할 수 없어요.' }[plan.reason];
      throw new DomainError(msg, plan.reason);
    }
    const claimed = db.prepare("UPDATE offer SET status = 'ACCEPTED', decided_at = ? WHERE id = ? AND status = 'PENDING'").run(now, o.id);
    if (claimed.changes !== 1) throw new DomainError('이미 처리된 제안이에요.', 'NOT_PENDING');
    const c = getCustomer(db, o.customerId);

    if (plan.releaseReservationId) {
      db.prepare("UPDATE reservation SET status = 'MOVED' WHERE id = ?").run(plan.releaseReservationId);
      releaseHolds(db, plan.releaseReservationId);
    }
    let body = '';
    if (plan.create) {
      const w = waitlists.find((x) => x.id === plan.fulfillWaitlistId)!;
      if (!plan.releaseReservationId) assertCanReserve(db, store, c, now);
      const src = plan.releaseReservationId ? getReservation(db, plan.releaseReservationId) : null;
      const info = db.prepare(
        `INSERT INTO reservation (store_id, customer_id, resource_id, start_at, end_at, status, source, menu, party_size,
           moved_from_start, reconfirmed, reconfirm_token, created_at) VALUES (?, ?, ?, ?, ?, 'CONFIRMED', 'WAITLIST', ?, ?, ?, 1, ?, ?)`,
      ).run(store.id, c.id, plan.create.resourceId, plan.create.startAt, plan.create.endAt, w.menu ?? src?.menu ?? null,
        w.partySize ?? src?.partySize ?? null, src?.startAt ?? null, newToken(), now);
      holdSlots(db, Number(info.lastInsertRowid), plan.create.resourceId, plan.create.startAt, plan.create.endAt);
      body = `[${store.name}] 변경이 확정되었어요. ${getResource(db, plan.create.resourceId)?.name} ${fmtRange(plan.create.startAt, plan.create.endAt)}${
        src ? ` (기존 ${getResource(db, src.resourceId)?.name} ${fmtTime(src.startAt)} 예약은 취소)` : ''
      }`;
    }
    if (plan.move) {
      const r = getReservation(db, plan.move.reservationId)!;
      releaseHolds(db, r.id);
      db.prepare("UPDATE reservation SET start_at = ?, end_at = ?, source = 'PULL', discount_pct = ?, moved_from_start = ?, reconfirmed = 1 WHERE id = ?")
        .run(plan.move.startAt, plan.move.endAt, plan.move.discountPct, r.startAt, r.id);
      holdSlots(db, r.id, r.resourceId, plan.move.startAt, plan.move.endAt);
      body = `[${store.name}] 예약을 ${fmtRange(plan.move.startAt, plan.move.endAt)}로 앞당겼어요.${
        plan.move.discountPct > 0 ? ` 현장에서 ${plan.move.discountPct}% 할인이 적용돼요.` : ''
      }`;
    }
    if (plan.fulfillWaitlistId) db.prepare("UPDATE waitlist SET status = 'FULFILLED' WHERE id = ?").run(plan.fulfillWaitlistId);
    for (const id of plan.voidWaitlistIds) db.prepare("UPDATE waitlist SET status = 'VOIDED' WHERE id = ?").run(id);
    for (const id of plan.voidOfferIds) db.prepare("UPDATE offer SET status = 'VOID', decided_at = ? WHERE id = ?").run(now, id);
    applyFill(db, store.id, plan.fill, o.kind, now);
    const src = plan.releaseReservationId ?? plan.move?.reservationId ?? null;
    for (const nv of plan.newVacancies) {
      insertVacancy(db, store.id, nv, { now, sourceReservationId: src });
      logEvent(db, store.id, now, 'VACANCY', `공실 발생: ${getResource(db, nv.resourceId)?.name} ${fmtRange(nv.startAt, nv.endAt)} (${nv.reason === 'PULLED_FORWARD' ? '당김으로 빈 자리 · 연쇄 당김 없음' : '대기 이동으로 빈 자리'})`);
    }
    sendMessage(db, { storeId: store.id, phone: c.phone, kind: 'CONFIRM', now, link: `/s/${store.slug}/me`, body });
    logEvent(db, store.id, now, 'ACCEPT', `제안 수락: ${customerLabel(c.name, c.phone)} (${o.kind === 'PULL' ? `당김 ${o.discountPct}%` : '대기'})`);
    return body;
  }).immediate();
  runEngineAt(db, now);
  return { message: result };
}

export function declineOffer(db: Db, token: string) {
  const now = sync(db);
  const o = findOffers(db, 'o.token = ?', [token])[0];
  if (!o) throw new DomainError('유효하지 않은 링크예요.');
  const changed = db.prepare("UPDATE offer SET status = 'DECLINED', decided_at = ? WHERE id = ? AND status = 'PENDING'").run(now, o.id);
  if (changed.changes !== 1) throw new DomainError('이미 처리된 제안이에요.');
  runEngineAt(db, now);
  return { message: '알겠어요. 다음 분께 안내할게요.' };
}

export function respondReconfirm(db: Db, token: string, answer: 'YES' | 'NO') {
  const now = sync(db);
  const r = findReservations(db, 'r.reconfirm_token = ?', [token])[0];
  if (!r) throw new DomainError('유효하지 않은 링크예요.');
  if (r.status !== 'CONFIRMED') throw new DomainError(r.cancelReason === 'NO_RECONFIRM' ? '응답 마감이 지나 예약이 자동 취소되었어요.' : '이미 처리된 예약이에요.');
  if (answer === 'YES') {
    db.prepare('UPDATE reservation SET reconfirmed = 1 WHERE id = ?').run(r.id);
    logEvent(db, r.storeId, now, 'RECONFIRM', `재확인 응답(갑니다): ${getCustomer(db, r.customerId).name}`);
    return { message: '확인했어요. 이따 뵐게요!' };
  }
  cancelByCustomer(db, { phone: getCustomer(db, r.customerId).phone, reservationId: r.id });
  return { message: '예약을 취소했어요. 다음에 또 찾아주세요.' };
}

/** QR 체크인: 토큰 검증(30초 갱신, 직전 구간까지 허용) → 전화번호 인증 → 시작 ±N분 예약 출석 */
export function checkinWithQr(db: Db, input: { qrToken: string; phone: string; code: string }) {
  const now = sync(db);
  const v = verifyQrToken(input.qrToken, now, qrSecret(db));
  if (!v.ok) {
    throw new DomainError(v.reason === 'EXPIRED' ? 'QR 코드가 만료되었어요. 매장 화면의 새 QR을 다시 스캔해 주세요.' : '올바르지 않은 QR 코드예요.', `QR_${v.reason}`);
  }
  verifyCode(input.code);
  const phone = requirePhone(input.phone);
  const store = getStoreById(db, v.storeId);
  const c = getCustomerByPhone(db, phone);
  if (!store || !c) throw new DomainError('오늘 이 매장 예약을 찾을 수 없어요.');
  const day = kstDayStart(now);
  const rs = findReservations(db, 'r.store_id = ? AND r.customer_id = ? AND r.start_at >= ? AND r.start_at < ?', [store.id, c.id, day, day + 24 * HOUR]);
  const target = rs.find((r) => checkinCheck(r, now, store.settings).ok);
  if (!target) {
    const reasons = rs.map((r) => checkinCheck(r, now, store.settings)).filter((x) => !x.ok).map((x) => (x as { reason: string }).reason);
    const w = store.settings.checkinWindowMinutes;
    if (reasons.includes('TOO_EARLY')) throw new DomainError(`아직 체크인 시간이 아니에요. 시작 ${w}분 전부터 체크인할 수 있어요.`, 'TOO_EARLY');
    if (reasons.includes('TOO_LATE')) throw new DomainError(`체크인 가능 시간(시작 ±${w}분)이 지났어요. 매장에 문의해 주세요.`, 'TOO_LATE');
    throw new DomainError('오늘 이 매장 예약을 찾을 수 없어요.');
  }
  db.prepare("UPDATE reservation SET status = 'CHECKED_IN', checked_in_at = ? WHERE id = ? AND status = 'CONFIRMED'").run(now, target.id);
  logEvent(db, store.id, now, 'CHECKIN', `QR 체크인: ${customerLabel(c.name, c.phone)} ${getResource(db, target.resourceId)?.name}`);
  return { message: `${c.name}님, 체크인되었어요. ${getResource(db, target.resourceId)?.name} ${fmtRange(target.startAt, target.endAt)}` };
}

// ───────────── 사장님 ─────────────

export function ownerCheckin(db: Db, reservationId: number) {
  const now = sync(db);
  const r = getReservation(db, reservationId);
  if (!r || r.status !== 'CONFIRMED') throw new DomainError('체크인할 수 없는 예약이에요.');
  db.prepare("UPDATE reservation SET status = 'CHECKED_IN', checked_in_at = ? WHERE id = ?").run(now, r.id);
  logEvent(db, r.storeId, now, 'CHECKIN', `수동 체크인: ${getCustomer(db, r.customerId).name}`);
  return { message: '체크인 처리했어요.' };
}

/** 노쇼 판정 취소: 횟수 복구. 공실이 아직 아무에게도 채워지지 않았다면 자리도 되돌린다. */
export function ownerRevokeNoShow(db: Db, reservationId: number) {
  const now = sync(db);
  const msg = db.transaction(() => {
    const r = getReservation(db, reservationId);
    if (!r || r.status !== 'NO_SHOW') throw new DomainError('노쇼 상태인 예약이 아니에요.');
    db.prepare('UPDATE customer SET no_show_count = MAX(0, no_show_count - 1) WHERE id = ?').run(r.customerId);
    const vac = findVacancies(db, "source_reservation_id = ? AND reason = 'NO_SHOW'", [r.id]);
    const untouched = vac.length > 0 && vac.every((v) => v.status === 'OPEN' && v.parentId === null);
    if (untouched) {
      for (const v of vac) db.prepare("UPDATE vacancy SET status = 'CLOSED', closed_at = ? WHERE id = ?").run(now, v.id);
      db.prepare("UPDATE reservation SET status = 'CHECKED_IN', checked_in_at = ? WHERE id = ?").run(now, r.id);
      holdSlots(db, r.id, r.resourceId, r.startAt, r.endAt);
    } else {
      db.prepare("UPDATE reservation SET status = 'NOSHOW_REVOKED' WHERE id = ?").run(r.id);
    }
    logEvent(db, r.storeId, now, 'REVOKE', `노쇼 판정 취소: ${getCustomer(db, r.customerId).name}`);
    return untouched ? '노쇼 판정을 취소하고 체크인으로 바꿨어요.' : '노쇼 횟수를 되돌렸어요. (자리는 이미 다른 분이 이용 중)';
  }).immediate();
  return { message: msg };
}

export function ownerToggleDiscount(db: Db, reservationId: number) {
  const r = getReservation(db, reservationId);
  if (!r || r.discountPct <= 0) throw new DomainError('할인 대상 예약이 아니에요.');
  db.prepare('UPDATE reservation SET discount_applied = 1 - discount_applied WHERE id = ?').run(r.id);
  return { message: r.discountApplied ? '적용 완료를 해제했어요.' : '할인 적용 완료로 표시했어요.' };
}

const SETTING_RANGES: Record<keyof Settings, [number, number] | 'bool'> = {
  noShowMinutes: [5, 60], checkinWindowMinutes: [5, 60], reconfirmEnabled: 'bool', reconfirmDayBeforeHour: [9, 22],
  reconfirmHoursBefore: [1, 12], reconfirmDeadlineMinutes: [15, 600], pullEnabled: 'bool', pullMinHours: [1, 12],
  pullDiscountPct: [0, 50], offerMinutes: [3, 120], noShowLimit: [1, 10], maxActiveReservations: [1, 10], maxActiveWaitlists: [1, 10],
};

export function updateSettings(db: Db, storeSlug: string, patch: Partial<Record<keyof Settings, unknown>>) {
  const store = requireStore(db, storeSlug);
  const next = { ...store.settings };
  for (const [k, range] of Object.entries(SETTING_RANGES) as [keyof Settings, [number, number] | 'bool'][]) {
    if (!(k in patch)) continue;
    if (range === 'bool') {
      (next as Record<string, unknown>)[k] = patch[k] === true || patch[k] === 'on' || patch[k] === 'true';
    } else {
      const n = Number(patch[k]);
      if (!Number.isFinite(n) || n < range[0] || n > range[1]) throw new DomainError(`설정값이 허용 범위를 벗어났어요 (${k}: ${range[0]}~${range[1]}).`);
      (next as Record<string, unknown>)[k] = Math.round(n);
    }
  }
  if (next.reconfirmDeadlineMinutes >= next.reconfirmHoursBefore * 60) {
    throw new DomainError('무응답 마감은 2차 재확인 문자보다 뒤(시작에 더 가까운 시각)여야 해요.');
  }
  db.prepare('UPDATE store SET settings = ? WHERE id = ?').run(JSON.stringify(next), store.id);
  runEngineAt(db, sync(db));
  return { message: '설정을 저장했어요.' };
}
