// 저장소: DB 행 ↔ 엔진 타입 매핑과 반복되는 쓰기 연산. 비즈니스 판단은 하지 않는다.
import { randomBytes } from 'node:crypto';
import type { Db } from '../db';
import {
  DEFAULT_SETTINGS,
  HOUR,
  type Ms,
  type Offer,
  type Reservation,
  type Settings,
  type Vacancy,
  type WaitEntry,
} from '../engine';
import type { VacancySeed } from '../engine/vacancy';
import { verticalOf, type Vertical } from '../verticals';
import { DomainError } from './errors';

export interface Store {
  id: number;
  slug: string;
  name: string;
  vertical: Vertical;
  openHour: number;
  closeHour: number;
  settings: Settings;
}
export interface Resource {
  id: number;
  storeId: number;
  name: string;
  capacity: number | null;
  sort: number;
}
export interface Customer {
  id: number;
  phone: string;
  name: string;
  noShowCount: number;
}
export interface ReservationRow extends Reservation {
  cancelReason: string | null;
  menu: string | null;
  partySize: number | null;
  discountPct: number;
  discountApplied: boolean;
  movedFromStart: number | null;
  reconfirmToken: string | null;
  checkedInAt: number | null;
}
export interface WaitRow extends WaitEntry {
  menu: string | null;
  partySize: number | null;
}
export interface OfferRow extends Offer {
  token: string;
  decidedAt: number | null;
}
export interface VacancyRow extends Vacancy {
  parentId: number | null;
  rootId: number | null;
  sourceReservationId: number | null;
  filledBy: string | null;
  filledMinutes: number;
  closedAt: number | null;
}

export const newToken = () => randomBytes(16).toString('base64url');

// ── 매장 ──
type StoreDbRow = { id: number; slug: string; name: string; vertical: string; openHour: number; closeHour: number; settings: string };
const STORE_COLS = 'id, slug, name, vertical, open_hour openHour, close_hour closeHour, settings';
const mapStore = (r: StoreDbRow): Store => {
  const vertical = verticalOf(r.vertical);
  return { ...r, vertical, settings: { ...DEFAULT_SETTINGS, ...vertical.settings, ...JSON.parse(r.settings) } };
};
export const getStores = (db: Db): Store[] =>
  (db.prepare(`SELECT ${STORE_COLS} FROM store ORDER BY id`).all() as StoreDbRow[]).map(mapStore);
export const getStoreBySlug = (db: Db, slug: string): Store | null => {
  const r = db.prepare(`SELECT ${STORE_COLS} FROM store WHERE slug = ?`).get(slug) as StoreDbRow | undefined;
  return r ? mapStore(r) : null;
};
export const getStoreById = (db: Db, id: number): Store | null => {
  const r = db.prepare(`SELECT ${STORE_COLS} FROM store WHERE id = ?`).get(id) as StoreDbRow | undefined;
  return r ? mapStore(r) : null;
};
export const requireStore = (db: Db, slug: string): Store => {
  const s = getStoreBySlug(db, slug);
  if (!s) throw new DomainError('매장을 찾을 수 없어요.');
  return s;
};

export const getResources = (db: Db, storeId: number): Resource[] =>
  db
    .prepare('SELECT id, store_id storeId, name, capacity, sort FROM resource WHERE store_id = ? ORDER BY sort, id')
    .all(storeId) as Resource[];
export const getResource = (db: Db, id: number): Resource | null =>
  (db.prepare('SELECT id, store_id storeId, name, capacity, sort FROM resource WHERE id = ?').get(id) as Resource | undefined) ?? null;

// ── 고객 ──
const CUST_COLS = 'id, phone, name, no_show_count noShowCount';
export const getCustomerByPhone = (db: Db, phone: string): Customer | null =>
  (db.prepare(`SELECT ${CUST_COLS} FROM customer WHERE phone = ?`).get(phone) as Customer | undefined) ?? null;
export const getCustomer = (db: Db, id: number): Customer =>
  db.prepare(`SELECT ${CUST_COLS} FROM customer WHERE id = ?`).get(id) as Customer;
export function upsertCustomer(db: Db, phone: string, name: string): Customer {
  db.prepare('INSERT INTO customer (phone, name) VALUES (?, ?) ON CONFLICT(phone) DO UPDATE SET name = excluded.name').run(phone, name);
  return getCustomerByPhone(db, phone)!;
}

// ── 예약 ──
export const RES_COLS = `r.id, r.store_id storeId, r.customer_id customerId, r.resource_id resourceId, r.start_at startAt,
  r.end_at endAt, r.status, r.source, r.cancel_reason cancelReason, r.menu, r.party_size partySize,
  r.discount_pct discountPct, r.discount_applied discountApplied, r.moved_from_start movedFromStart,
  r.reconfirm_sent reconfirmSent, r.reconfirmed, r.reconfirm_token reconfirmToken, r.checked_in_at checkedInAt,
  r.created_at createdAt`;
type RawRes = Omit<ReservationRow, 'reconfirmed' | 'discountApplied'> & { reconfirmed: number; discountApplied: number };
export const mapRes = (r: RawRes): ReservationRow => ({ ...r, reconfirmed: !!r.reconfirmed, discountApplied: !!r.discountApplied });
export const findReservations = (db: Db, where: string, params: unknown[] = []): ReservationRow[] =>
  (db.prepare(`SELECT ${RES_COLS} FROM reservation r WHERE ${where} ORDER BY r.start_at, r.id`).all(...params) as RawRes[]).map(mapRes);
export const getReservation = (db: Db, id: number): ReservationRow | null => findReservations(db, 'r.id = ?', [id])[0] ?? null;

/** 예약이 차지하는 1시간 칸들의 시작 시각 */
export function hourSlots(startAt: Ms, endAt: Ms): Ms[] {
  const out: Ms[] = [];
  for (let t = Math.floor(startAt / HOUR) * HOUR; t < endAt; t += HOUR) out.push(t);
  return out;
}

/** 칸 확보. PRIMARY KEY 충돌이면 이미 다른 예약이 있는 것 → 트랜잭션 전체가 롤백된다. */
export function holdSlots(db: Db, reservationId: number, resourceId: number, startAt: Ms, endAt: Ms) {
  const ins = db.prepare('INSERT INTO slot_hold (resource_id, slot_start, reservation_id) VALUES (?, ?, ?)');
  try {
    for (const t of hourSlots(startAt, endAt)) ins.run(resourceId, t, reservationId);
  } catch (e) {
    if ((e as { code?: string }).code?.startsWith('SQLITE_CONSTRAINT')) {
      throw new DomainError('방금 다른 분이 먼저 예약했어요. 다른 시간을 골라 주세요.', 'SLOT_TAKEN');
    }
    throw e;
  }
}
export const releaseHolds = (db: Db, reservationId: number) =>
  db.prepare('DELETE FROM slot_hold WHERE reservation_id = ?').run(reservationId);

// ── 대기 ──
const WAIT_COLS = `id, store_id storeId, customer_id customerId, group_id groupId, rank, resource_id resourceId,
  start_at startAt, end_at endAt, source_reservation_id sourceReservationId, status, menu, party_size partySize, created_at createdAt`;
export const findWaitlists = (db: Db, where: string, params: unknown[] = []): WaitRow[] =>
  db.prepare(`SELECT ${WAIT_COLS} FROM waitlist WHERE ${where} ORDER BY created_at, id`).all(...params) as WaitRow[];

// ── 공실 ──
const VAC_COLS = `id, store_id storeId, resource_id resourceId, start_at startAt, end_at endAt, reason, stage,
  pull_used pullUsed, status, parent_id parentId, root_id rootId, source_reservation_id sourceReservationId,
  filled_by filledBy, filled_minutes filledMinutes, created_at createdAt, closed_at closedAt`;
type RawVac = Omit<VacancyRow, 'pullUsed'> & { pullUsed: number };
export const findVacancies = (db: Db, where: string, params: unknown[] = []): VacancyRow[] =>
  (db.prepare(`SELECT ${VAC_COLS} FROM vacancy WHERE ${where} ORDER BY start_at, id`).all(...params) as RawVac[]).map(
    (v) => ({ ...v, pullUsed: !!v.pullUsed }),
  );
export const getVacancy = (db: Db, id: number): VacancyRow | null => findVacancies(db, 'id = ?', [id])[0] ?? null;

export function insertVacancy(
  db: Db,
  storeId: number,
  seed: VacancySeed,
  extra: { now: Ms; parentId?: number | null; rootId?: number | null; sourceReservationId?: number | null },
): number {
  const info = db
    .prepare(
      `INSERT INTO vacancy (store_id, resource_id, start_at, end_at, reason, stage, pull_used, status, parent_id, root_id,
        source_reservation_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'OPEN', ?, ?, ?, ?)`,
    )
    .run(storeId, seed.resourceId, seed.startAt, seed.endAt, seed.reason, seed.stage, seed.pullUsed ? 1 : 0,
      extra.parentId ?? null, extra.rootId ?? null, extra.sourceReservationId ?? null, extra.now);
  const id = Number(info.lastInsertRowid);
  if (!extra.rootId) db.prepare('UPDATE vacancy SET root_id = ? WHERE id = ?').run(id, id);
  return id;
}

// ── 제안 ──
const OFFER_COLS = `o.id, o.vacancy_id vacancyId, o.kind, o.waitlist_id waitlistId, o.reservation_id reservationId,
  o.customer_id customerId, o.token, o.expires_at expiresAt, o.discount_pct discountPct, o.status, o.created_at createdAt,
  o.decided_at decidedAt`;
export const findOffers = (db: Db, where: string, params: unknown[] = []): OfferRow[] =>
  db.prepare(`SELECT ${OFFER_COLS} FROM offer o JOIN vacancy v ON v.id = o.vacancy_id WHERE ${where} ORDER BY o.id`).all(...params) as OfferRow[];

// ── 엔진 입력 묶음 (한 번에 읽어 N+1 방지) ──
export function engineState(db: Db, storeId: number) {
  return {
    vacancies: findVacancies(db, "store_id = ? AND status = 'OPEN'", [storeId]),
    waitlists: findWaitlists(db, "store_id = ? AND status = 'ACTIVE'", [storeId]),
    reservations: findReservations(db, "r.store_id = ? AND r.status = 'CONFIRMED'", [storeId]),
    offers: findOffers(db, "v.store_id = ? AND (o.status = 'PENDING' OR v.status = 'OPEN')", [storeId]),
  };
}

// ── 문자함 · 로그 · 메타 ──
export function sendMessage(
  db: Db,
  m: { storeId: number | null; phone: string; kind: string; body: string; link?: string | null; now: Ms },
) {
  db.prepare('INSERT INTO message (store_id, phone, kind, body, link, sent_at) VALUES (?, ?, ?, ?, ?, ?)').run(
    m.storeId, m.phone, m.kind, m.body, m.link ?? null, m.now,
  );
}
export function logEvent(db: Db, storeId: number | null, now: Ms, kind: string, text: string) {
  db.prepare('INSERT INTO event_log (store_id, at, kind, text) VALUES (?, ?, ?, ?)').run(storeId, now, kind, text);
}
export const getMeta = (db: Db, key: string): string | null =>
  (db.prepare('SELECT value FROM meta WHERE key = ?').get(key) as { value: string } | undefined)?.value ?? null;
export const setMeta = (db: Db, key: string, value: string) =>
  db.prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value);

export function qrSecret(db: Db): string {
  let s = getMeta(db, 'qr_secret');
  if (!s) {
    s = randomBytes(24).toString('base64url');
    setMeta(db, 'qr_secret', s);
  }
  return s;
}
