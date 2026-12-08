// 엔진 실행기: 엔진의 순수 결정을 DB에 반영한다. 시간 순서대로 이벤트를 하나씩 처리한다.
import type { Db } from '../db';
import {
  decideVacancy,
  nextEventAt,
  noShowDue,
  reconfirmAction,
  type Decision,
  type Ms,
  type VacancyReason,
} from '../engine';
import { DAY } from '../engine/time';
import { REASON_LABEL, fmtRange, fmtTime } from '../format';
import { clockNow, setClock } from './clock';
import {
  engineState,
  findOffers,
  findReservations,
  getCustomer,
  getMeta,
  getResource,
  getStores,
  insertVacancy,
  logEvent,
  newToken,
  releaseHolds,
  sendMessage,
  setMeta,
  type ReservationRow,
  type Store,
  type VacancyRow,
} from './repo';

const resName = (db: Db, id: number) => getResource(db, id)?.name ?? `#${id}`;

/**
 * 예약을 비우고(칸 반납) 남은 미래 구간을 공실로 만든다. 그 예약을 옮기려던 변경 대기와 관련 제안은 무효.
 * 호출자는 예약 상태를 먼저 바꿔 둔다.
 */
export function releaseReservation(db: Db, store: Store, r: ReservationRow, now: Ms, reason: VacancyReason): number | null {
  releaseHolds(db, r.id);
  const voided = db
    .prepare("UPDATE waitlist SET status = 'VOIDED' WHERE source_reservation_id = ? AND status = 'ACTIVE' RETURNING id")
    .all(r.id) as { id: number }[];
  const ids = voided.map((w) => w.id);
  db.prepare(
    `UPDATE offer SET status = 'VOID', decided_at = ? WHERE status = 'PENDING'
       AND (reservation_id = ? OR waitlist_id IN (${ids.length ? ids.join(',') : 'NULL'}))`,
  ).run(now, r.id);
  const startAt = Math.max(r.startAt, now);
  if (r.endAt <= startAt) return null;
  const id = insertVacancy(
    db, store.id,
    { resourceId: r.resourceId, startAt, endAt: r.endAt, reason, stage: 'RANK1', pullUsed: false },
    { now, sourceReservationId: r.id },
  );
  logEvent(db, store.id, now, 'VACANCY', `공실 발생: ${resName(db, r.resourceId)} ${fmtRange(startAt, r.endAt)} (${REASON_LABEL[reason]})`);
  return id;
}

function markNoShow(db: Db, store: Store, r: ReservationRow, now: Ms) {
  db.prepare("UPDATE reservation SET status = 'NO_SHOW' WHERE id = ?").run(r.id);
  db.prepare('UPDATE customer SET no_show_count = no_show_count + 1 WHERE id = ?').run(r.customerId);
  const c = getCustomer(db, r.customerId);
  logEvent(db, store.id, now, 'NO_SHOW', `노쇼 판정: ${c.name}(${c.phone.slice(-4)}) ${resName(db, r.resourceId)} ${fmtRange(r.startAt, r.endAt)} · 누적 ${c.noShowCount}회`);
  sendMessage(db, {
    storeId: store.id, phone: c.phone, kind: 'NOSHOW', now,
    body: `[${store.name}] ${fmtRange(r.startAt, r.endAt)} 예약이 노쇼로 처리되었어요(누적 ${c.noShowCount}회). ${
      c.noShowCount >= store.settings.noShowLimit ? '노쇼 누적으로 당분간 예약이 제한됩니다.' : ''
    }`.trim(),
  });
  releaseReservation(db, store, r, now, 'NO_SHOW');
}

function handleReservations(db: Db, store: Store, now: Ms) {
  const s = store.settings;
  for (const r of findReservations(db, "r.store_id = ? AND r.status = 'CONFIRMED' AND r.end_at > ?", [store.id, now - DAY])) {
    const a = reconfirmAction(r, now, s);
    const c = getCustomer(db, r.customerId);
    if (a === 'SEND1' || a === 'SEND2') {
      const token = r.reconfirmToken ?? newToken();
      db.prepare('UPDATE reservation SET reconfirm_sent = ?, reconfirm_token = ? WHERE id = ?').run(a === 'SEND1' ? 1 : 2, token, r.id);
      const deadline = r.startAt - s.reconfirmDeadlineMinutes * 60_000;
      sendMessage(db, {
        storeId: store.id, phone: c.phone, kind: 'RECONFIRM', now, link: `/reconfirm/${token}`,
        body: `[${store.name}] ${fmtRange(r.startAt, r.endAt)} ${resName(db, r.resourceId)} 예약, 오시나요? ${fmtTime(deadline)}까지 응답이 없으면 자동 취소돼요.`,
      });
      logEvent(db, store.id, now, 'RECONFIRM', `재확인 문자(${a === 'SEND1' ? '전날' : '당일'}) → ${c.name}(${c.phone.slice(-4)})`);
    } else if (a === 'CANCEL') {
      db.prepare("UPDATE reservation SET status = 'CANCELLED', cancel_reason = 'NO_RECONFIRM' WHERE id = ?").run(r.id);
      sendMessage(db, {
        storeId: store.id, phone: c.phone, kind: 'CANCEL', now,
        body: `[${store.name}] 재확인 응답이 없어 ${fmtRange(r.startAt, r.endAt)} 예약이 자동 취소되었어요.`,
      });
      logEvent(db, store.id, now, 'CANCEL', `재확인 무응답 자동 취소: ${c.name}(${c.phone.slice(-4)})`);
      releaseReservation(db, store, r, now, 'NO_RECONFIRM');
      continue;
    } else if (a === 'SKIP') {
      db.prepare('UPDATE reservation SET reconfirmed = 1 WHERE id = ?').run(r.id);
    }
    if (noShowDue(r, now, s)) markNoShow(db, store, r, now);
  }
}

function applyOffer(db: Db, store: Store, v: VacancyRow, d: Extract<Decision, { type: 'OFFER' }>, now: Ms) {
  const token = newToken();
  db.prepare(
    `INSERT INTO offer (vacancy_id, kind, waitlist_id, reservation_id, customer_id, token, expires_at, discount_pct, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', ?)`,
  ).run(v.id, d.kind, d.waitlistId, d.reservationId, d.customerId, token, d.expiresAt, d.discountPct, now);
  db.prepare('UPDATE vacancy SET stage = ? WHERE id = ?').run(d.stage, v.id);
  const c = getCustomer(db, d.customerId);
  const link = `/offer/${token}`;
  let body: string;
  if (d.kind === 'WAITLIST') {
    const w = db.prepare('SELECT resource_id r, start_at s, end_at e, source_reservation_id src FROM waitlist WHERE id = ?').get(d.waitlistId) as {
      r: number; s: number; e: number; src: number | null;
    };
    const src = w.src ? findReservations(db, 'r.id = ?', [w.src])[0] : null;
    body = `[${store.name}] 대기하신 ${resName(db, w.r)} ${fmtRange(w.s, w.e)} 자리가 났어요. ${fmtTime(d.expiresAt)}까지 확정해 주세요.${
      src ? ` 확정하면 기존 ${resName(db, src.resourceId)} ${fmtTime(src.startAt)} 예약은 자동으로 취소돼요.` : ''
    }`;
  } else {
    const r = findReservations(db, 'r.id = ?', [d.reservationId])[0];
    const newEnd = v.startAt + (r.endAt - r.startAt);
    body = `[${store.name}] 예약하신 ${resName(db, r.resourceId)} ${fmtRange(r.startAt, r.endAt)}을 ${fmtTime(v.startAt)}~${fmtTime(newEnd)}로 앞당길 수 있어요. ${store.vertical.pullBenefit(d.discountPct)}. ${fmtTime(d.expiresAt)}까지 확정해 주세요.`;
  }
  sendMessage(db, { storeId: store.id, phone: c.phone, kind: 'OFFER', body, link, now });
  const stageLabel = d.stage === 'RANK1' ? '1순위' : d.stage === 'RANK2' ? '2순위' : `당김(${d.discountPct}%)`;
  logEvent(db, store.id, now, 'OFFER', `${stageLabel} 제안 → ${c.name}(${c.phone.slice(-4)}) · ${resName(db, v.resourceId)} ${fmtRange(v.startAt, v.endAt)}`);
}

function handleVacancies(db: Db, store: Store, now: Ms) {
  // 제안 하나가 다른 공실의 후보(진행 중 고객)를 바꾸므로, 변화가 있을 때마다 상태를 다시 읽는다.
  for (let guard = 0; guard < 200; guard++) {
    const st = engineState(db, store.id);
    let acted = false;
    for (const v of st.vacancies) {
      const d = decideVacancy({ vacancy: v, ...st, now, settings: store.settings });
      if (d.type === 'OFFER') {
        applyOffer(db, store, v, d, now);
      } else if (d.type === 'TIMEDEAL' && v.stage !== 'TIMEDEAL') {
        db.prepare("UPDATE vacancy SET stage = 'TIMEDEAL' WHERE id = ?").run(v.id);
        logEvent(db, store.id, now, 'TIMEDEAL', `타임딜 노출: ${resName(db, v.resourceId)} ${fmtRange(Math.max(v.startAt, now), v.endAt)}`);
      } else if (d.type === 'EXPIRE') {
        db.prepare("UPDATE vacancy SET status = 'EXPIRED', closed_at = ? WHERE id = ?").run(now, v.id);
      } else continue;
      acted = true;
      break;
    }
    if (!acted) return;
  }
}

function runStore(db: Db, store: Store, now: Ms) {
  db.transaction(() => {
    for (const o of findOffers(db, "v.store_id = ? AND o.status = 'PENDING' AND o.expires_at <= ?", [store.id, now])) {
      db.prepare("UPDATE offer SET status = 'EXPIRED', decided_at = ? WHERE id = ?").run(now, o.id);
      const c = getCustomer(db, o.customerId);
      logEvent(db, store.id, now, 'EXPIRE', `제안 응답 시간 초과: ${c.name}(${c.phone.slice(-4)}) → 다음 순서로`);
    }
    handleReservations(db, store, now);
    handleVacancies(db, store, now);
  }).immediate();
}

/** 모든 매장에 대해 now 시점의 엔진 처리를 한 번 실행 */
export function runEngineAt(db: Db, now: Ms) {
  for (const store of getStores(db)) runStore(db, store, now);
}

export function nextEngineEvent(db: Db, now: Ms): Ms | null {
  let best: Ms | null = null;
  for (const store of getStores(db)) {
    const st = engineState(db, store.id);
    const t = nextEventAt({ now, offers: st.offers, vacancies: st.vacancies, reservations: st.reservations, settings: store.settings });
    if (t !== null && (best === null || t < best)) best = t;
  }
  return best;
}

/** 마지막 처리 시각부터 target까지 이벤트를 시간순으로 하나씩 처리한다. */
export function processUntil(db: Db, target: Ms) {
  let cursor = Number(getMeta(db, 'engine_cursor') ?? target);
  if (!(cursor <= target)) cursor = target;
  for (let guard = 0; guard < 1000; guard++) {
    const ne = nextEngineEvent(db, cursor);
    if (ne === null || ne > target) break;
    cursor = ne;
    runEngineAt(db, cursor);
  }
  runEngineAt(db, target);
  setMeta(db, 'engine_cursor', String(target));
}

/** 화면·액션 진입 시 호출: 데모 시계의 현재 시각까지 엔진을 따라잡게 한다. */
export function sync(db: Db): Ms {
  const now = clockNow(db);
  processUntil(db, now);
  return now;
}

export function advanceClock(db: Db, ms: Ms): Ms {
  const target = clockNow(db) + ms;
  processUntil(db, target);
  setClock(db, target);
  return target;
}

export function jumpToNextEvent(db: Db): Ms | null {
  const now = sync(db);
  const ne = nextEngineEvent(db, now);
  if (ne === null) return null;
  processUntil(db, ne);
  setClock(db, ne);
  return ne;
}
