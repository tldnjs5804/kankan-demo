// 사장님 "한눈에 보는 흐름": 공용 DB와 분리된 메모리 DB에서 실제 서비스 함수로 A~E 손님 시나리오를 돌리고,
// 단계마다 연습실 시간표·대기·공실·제안·문자 스냅샷을 남긴다. 화면은 이 스냅샷을 재생만 한다.
import { openDb, type Db } from '../db';
import { HOUR, type Ms } from '../engine';
import { fmtTime } from '../format';
import { acceptOffer, bookSlot, bookWithWaitlist, cancelByCustomer, registerWaitlist } from './actions';
import { billingSummary } from './queries';
import { getResources, getStoreBySlug } from './repo';
import { sync } from './runner';
import { seed } from './seed';

export type Letter = 'A' | 'B' | 'C' | 'D' | 'E';
export type StoryBlock = { id: number; resourceId: number; startAt: Ms; endAt: Ms; who: Letter; moved: boolean };
export type StoryWait = { who: Letter; rank: 1 | 2; resourceId: number; startAt: Ms; sourceResourceId: number | null; sourceStartAt: Ms | null };
export type StoryVacancy = { id: number; resourceId: number; startAt: Ms; endAt: Ms; stage: string; reason: string };
export type StoryOffer = { who: Letter; resourceId: number; startAt: Ms; expiresAt: Ms };
export type StorySms = { to: Letter; kind: string; body: string };
export type SlotRef = { resourceId: number; startAt: Ms };
/** 그 단계에서 손님 휴대폰에 보이는 화면 한 장. 한 단계에 여러 장이면 차례로 보여 준다. */
export type Scene =
  | { who: Letter; kind: 'grid'; intent: 'book' | 'wait'; focus: SlotRef; taken: SlotRef[] }
  | ({ who: Letter; kind: 'book'; rank2?: SlotRef } & SlotRef)
  | ({ who: Letter; kind: 'wait' } & SlotRef)
  | ({ who: Letter; kind: 'me' } & SlotRef)
  | { who: Letter; kind: 'sms'; body: string }
  | ({ who: Letter; kind: 'offer'; from?: SlotRef; expiresAt: Ms } & SlotRef)
  | { who: Letter; kind: 'done'; title: string; body: string };
export type StoryStep = {
  key: string;
  title: string;
  owner: string;
  actor: Letter;
  focus: { resourceId: number; startAt: Ms };
  now: Ms;
  blocks: StoryBlock[];
  waits: StoryWait[];
  vacancies: StoryVacancy[];
  offers: StoryOffer[];
  sms: StorySms[];
  kpi: { booked: number; waiting: number; open: number; filled: number; billable: number; fee: number };
  scenes: Scene[];
};
export type OwnerStory = {
  storeName: string;
  resources: { id: number; name: string }[];
  from: Ms;
  to: Ms;
  cast: { letter: Letter; name: string }[];
  steps: StoryStep[];
};

const CAST: { letter: Letter; name: string; phone: string }[] = [
  { letter: 'A', name: '안지호', phone: '01070000001' },
  { letter: 'B', name: '배수아', phone: '01070000002' },
  { letter: 'C', name: '차민준', phone: '01070000003' },
  { letter: 'D', name: '도윤서', phone: '01070000004' },
  { letter: 'E', name: '은하준', phone: '01070000005' },
];
const CODE = '123456';
const SLUG = 'practice';

/** 시드 매장·자원은 남기고 예약 관련 데이터만 지워 빈 시간표에서 시작한다(FK 순서). */
function clearBookings(db: Db) {
  for (const t of ['offer', 'waitlist', 'slot_hold', 'vacancy', 'message', 'event_log', 'reservation', 'customer']) {
    db.prepare(`DELETE FROM ${t}`).run();
  }
}

export function buildOwnerStory(realNow: Ms = Date.now()): OwnerStory {
  const db = openDb(':memory:');
  try {
    seed(db, realNow);
    clearBookings(db);
    const now = sync(db);
    const store = getStoreBySlug(db, SLUG)!;
    const rooms = getResources(db, store.id);
    const R = Object.fromEntries(rooms.map((r) => [r.name, r.id])) as Record<string, number>;
    const base = now - 12 * HOUR; // 시드 시계는 오늘 12:00
    const at = (h: number) => base + h * HOUR;

    const byPhone = new Map(CAST.map((c) => [c.phone, c.letter]));
    const letterOf = (customerId: number): Letter => {
      const row = db.prepare('SELECT phone FROM customer WHERE id = ?').get(customerId) as { phone: string };
      return byPhone.get(row.phone)!;
    };
    const person = (l: Letter) => CAST.find((c) => c.letter === l)!;
    const name = (id: number) => rooms.find((r) => r.id === id)!.name;
    const slot = (rid: number, h: number) => `${name(rid)} ${fmtTime(at(h))}`;
    let lastMsg = 0;
    const steps: StoryStep[] = [];

    const ref = (rid: number, h: number): SlotRef => ({ resourceId: rid, startAt: at(h) });
    /** 행동 직전 시간표: 이미 찬 칸 */
    const taken = (): SlotRef[] =>
      db.prepare(`SELECT resource_id resourceId, start_at startAt FROM reservation WHERE store_id = ? AND status IN ('CONFIRMED','CHECKED_IN')`)
        .all(store.id) as SlotRef[];
    const pendingOffer = (l: Letter) =>
      db.prepare(`SELECT v.resource_id resourceId, v.start_at startAt, o.expires_at expiresAt FROM offer o
                  JOIN vacancy v ON v.id = o.vacancy_id JOIN customer c ON c.id = o.customer_id WHERE c.phone = ? AND o.status = 'PENDING'`)
        .get(person(l).phone) as SlotRef & { expiresAt: Ms };
    const snap = (key: string, actor: Letter, focus: SlotRef, title: string, owner: string, scenes: Scene[]) => {
      const blocks = (db.prepare(
        `SELECT id, resource_id resourceId, start_at startAt, end_at endAt, customer_id c, source FROM reservation
         WHERE store_id = ? AND status IN ('CONFIRMED','CHECKED_IN') ORDER BY start_at, resource_id`,
      ).all(store.id) as { id: number; resourceId: number; startAt: Ms; endAt: Ms; c: number; source: string }[])
        .map((r) => ({ id: r.id, resourceId: r.resourceId, startAt: r.startAt, endAt: r.endAt, who: letterOf(r.c), moved: r.source === 'WAITLIST' }));
      const waits = (db.prepare(
        `SELECT w.customer_id c, w.rank, w.resource_id resourceId, w.start_at startAt, s.resource_id sr, s.start_at ss
         FROM waitlist w LEFT JOIN reservation s ON s.id = w.source_reservation_id
         WHERE w.store_id = ? AND w.status = 'ACTIVE' ORDER BY w.id`,
      ).all(store.id) as { c: number; rank: 1 | 2; resourceId: number; startAt: Ms; sr: number | null; ss: Ms | null }[])
        .map((w) => ({ who: letterOf(w.c), rank: w.rank, resourceId: w.resourceId, startAt: w.startAt, sourceResourceId: w.sr, sourceStartAt: w.ss }));
      const vacancies = db.prepare(
        `SELECT id, resource_id resourceId, start_at startAt, end_at endAt, stage, reason FROM vacancy
         WHERE store_id = ? AND status = 'OPEN' ORDER BY id`,
      ).all(store.id) as StoryVacancy[];
      const offers = (db.prepare(
        `SELECT o.customer_id c, v.resource_id resourceId, v.start_at startAt, o.expires_at expiresAt
         FROM offer o JOIN vacancy v ON v.id = o.vacancy_id WHERE v.store_id = ? AND o.status = 'PENDING' ORDER BY o.id`,
      ).all(store.id) as { c: number; resourceId: number; startAt: Ms; expiresAt: Ms }[])
        .map((o) => ({ who: letterOf(o.c), resourceId: o.resourceId, startAt: o.startAt, expiresAt: o.expiresAt }));
      const msgs = db.prepare('SELECT id, phone, kind, body FROM message WHERE id > ? ORDER BY id').all(lastMsg) as { id: number; phone: string; kind: string; body: string }[];
      if (msgs.length) lastMsg = msgs[msgs.length - 1].id;
      const sms = msgs.filter((m) => byPhone.has(m.phone)).map((m) => ({ to: byPhone.get(m.phone)!, kind: m.kind, body: m.body }));
      const filled = (db.prepare("SELECT COUNT(*) n FROM vacancy WHERE store_id = ? AND status = 'FILLED'").get(store.id) as { n: number }).n;
      // 요금 대상: 채운 공실 수가 아니라 "새 손님으로 순증한 예약" 수(옮기기는 0원)
      const bill = billingSummary(db, store, sync(db));
      // 문자 장면은 이번 단계에 실제로 발송된 제안 문자 본문을 그대로 쓴다
      const filledScenes = scenes.map((sc) => (sc.kind === 'sms' ? { ...sc, body: sms.filter((m) => m.to === sc.who && m.kind === 'OFFER').at(-1)?.body ?? '' } : sc));
      steps.push({
        key, actor, focus, title, owner, now: sync(db), blocks, waits, vacancies, offers, sms, scenes: filledScenes,
        kpi: { booked: blocks.length, waiting: new Set(waits.map((w) => w.who)).size, open: vacancies.length, filled, billable: bill.chargedCount + bill.pendingCount, fee: bill.subtotal + bill.pendingFee },
      });
    };

    const book = (l: Letter, rid: number, h: number) =>
      bookSlot(db, { storeSlug: SLUG, resourceId: rid, startAt: at(h), hours: 1, name: person(l).name, phone: person(l).phone, code: CODE });
    const offerToken = (l: Letter) =>
      (db.prepare(`SELECT o.token FROM offer o JOIN customer c ON c.id = o.customer_id WHERE c.phone = ? AND o.status = 'PENDING'`)
        .get(person(l).phone) as { token: string }).token;
    const reservationOf = (l: Letter, rid: number, h: number) =>
      (db.prepare(`SELECT r.id FROM reservation r JOIN customer c ON c.id = r.customer_id
                   WHERE c.phone = ? AND r.resource_id = ? AND r.start_at = ? AND r.status = 'CONFIRMED'`)
        .get(person(l).phone, rid, at(h)) as { id: number }).id;

    const A = R['A룸'], B = R['B룸'], C = R['C룸'];

    const done = (who: Letter, title: string, body: string): Scene => ({ who, kind: 'done', title, body });
    const bookStep = (l: Letter, rid: number, h: number, key: string, title: string, owner: string) => {
      const before = taken();
      book(l, rid, h);
      snap(key, l, ref(rid, h), title, owner, [
        { who: l, kind: 'grid', intent: 'book', focus: ref(rid, h), taken: before },
        { who: l, kind: 'book', ...ref(rid, h) },
        done(l, '예약이 확정되었어요', `${slot(rid, h)} · 확정 문자를 보냈어요`),
      ]);
    };

    bookStep('A', A, 15, 'A-book', 'A 손님 예약', `${slot(A, 15)} 예약이 들어왔어요.`);
    bookStep('B', B, 15, 'B-book', 'B 손님 예약', `같은 15시, ${name(B)}도 찼어요. 15시대 손님이 몰리기 시작해요.`);
    bookStep('C', A, 16, 'C-book', 'C 손님 예약', `${slot(A, 16)}이 찼어요. ${name(A)}는 15·16시 연속으로 마감이에요.`);

    let before = taken();
    bookWithWaitlist(db, {
      storeSlug: SLUG, resourceId: C, startAt: at(15), hours: 1, name: person('D').name, phone: person('D').phone, code: CODE,
      waitlist: { consent: true, rank2: { resourceId: A, startAt: at(15) } },
    });
    snap('D-book', 'D', ref(C, 15), 'D 손님: 예약(1순위) + 2순위 대기',
      `D 손님은 원래 ${slot(A, 15)}을 원했지만 A가 먼저 잡았어요. 그래서 빈 ${slot(C, 15)}를 예약(1순위)하고, ${name(A)} 15시를 2순위로 걸어 뒀어요.`, [
        { who: 'D', kind: 'grid', intent: 'book', focus: ref(C, 15), taken: before },
        { who: 'D', kind: 'book', ...ref(C, 15), rank2: ref(A, 15) },
        done('D', '예약(1순위) 확정 + 2순위 대기', `${slot(C, 15)} 확정 · ${slot(A, 15)} 자리가 나면 문자로 알려드려요`),
      ]);

    before = taken();
    registerWaitlist(db, {
      storeSlug: SLUG, name: person('E').name, phone: person('E').phone, code: CODE, consent: true, hours: 1,
      rank1: { resourceId: C, startAt: at(15) },
    });
    snap('E-wait', 'E', ref(C, 15), 'E 손님: 마감 칸 1순위 대기',
      `15시는 세 방이 모두 찼어요. E 손님은 ${slot(C, 15)}에 1순위 대기를 걸었어요.`, [
        { who: 'E', kind: 'grid', intent: 'wait', focus: ref(C, 15), taken: before },
        { who: 'E', kind: 'wait', ...ref(C, 15) },
        done('E', '1순위 대기 등록', `${slot(C, 15)} 자리가 나면 문자로 알려드려요`),
      ]);

    cancelByCustomer(db, { phone: person('A').phone, reservationId: reservationOf('A', A, 15) });
    snap('A-cancel', 'A', ref(A, 15), 'A 손님 취소 → 공실 → D에게 문자',
      `A 손님이 취소해서 ${slot(A, 15)}이 비었어요. 이 칸을 2순위로 기다리던 D 손님에게 자동으로 문자가 나갔어요.`, [
        { who: 'A', kind: 'me', ...ref(A, 15) },
        done('A', '예약이 취소되었어요', `${slot(A, 15)} · 사장님께 전화할 필요 없어요`),
        { who: 'D', kind: 'sms', body: '' },
      ]);

    let o = pendingOffer('D');
    acceptOffer(db, offerToken('D'));
    snap('D-move', 'D', ref(A, 15), 'D 손님 이동 → 원래 칸이 다시 열림 → E에게 문자',
      `D 손님이 문자 링크로 확정해서 ${name(A)} 15시로 옮겼어요. 그러면서 D의 1순위였던 ${slot(C, 15)}가 풀렸고, 그 칸을 1순위로 기다리던 E 손님에게 문자가 나갔어요.`, [
        { who: 'D', kind: 'offer', resourceId: o.resourceId, startAt: o.startAt, expiresAt: o.expiresAt, from: ref(C, 15) },
        done('D', '변경이 확정되었어요', `${slot(A, 15)}로 옮겼어요 · ${slot(C, 15)} 예약은 자동 취소`),
        { who: 'E', kind: 'sms', body: '' },
      ]);

    o = pendingOffer('E');
    acceptOffer(db, offerToken('E'));
    snap('E-fill', 'E', ref(C, 15), 'E 손님 확정 → 모든 칸이 다시 참',
      `E 손님이 확정해서 ${name(C)} 15시도 채워졌어요. 취소 1건이 연쇄로 이어져 빈 칸 없이 2번 다시 채워졌어요. 사장님은 아무것도 하지 않았어요.`, [
        { who: 'E', kind: 'offer', resourceId: o.resourceId, startAt: o.startAt, expiresAt: o.expiresAt },
        done('E', '예약이 확정되었어요', `${slot(C, 15)} · 기다린 보람이 있었어요`),
      ]);

    return {
      storeName: store.name,
      resources: rooms.map((r) => ({ id: r.id, name: r.name })),
      from: at(14),
      to: at(18),
      cast: CAST.map(({ letter, name }) => ({ letter, name })),
      steps,
    };
  } finally {
    db.close();
  }
}
