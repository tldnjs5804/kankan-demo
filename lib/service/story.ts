// 사장님 "한눈에 보는 칸칸": 공용 DB와 분리된 메모리 DB에서 실제 서비스 함수로 연습실의 하루를 돌리고,
// 단계마다 시간표·대기·공실·제안·문자 스냅샷과 손님 휴대폰 장면을 남긴다. 화면은 이 스냅샷을 재생만 한다.
// 하루 흐름: 문자 링크 예약 → 취소 1건의 연쇄 회수 → 재확인 무응답 자동 취소 → 당김 할인 → 타임딜 → QR 체크인 → 노쇼 → 하루 정산
import { openDb, type Db } from '../db';
import { HOUR, MIN, makeQrToken, type Ms } from '../engine';
import { recovered, type BillingReservation, type Recovered } from '../engine/billing';
import { REASON_LABEL, fmtEnd, fmtTime } from '../format';
import { verticalOf } from '../verticals';
import {
  acceptOffer,
  bookSlot,
  bookTimedeal,
  bookWithWaitlist,
  cancelByCustomer,
  checkinWithQr,
  registerWaitlist,
  respondReconfirm,
} from './actions';
import { clockNow } from './clock';
import { findReservations, getResources, getStoreBySlug, qrSecret, type ReservationRow } from './repo';
import { advanceClock, sync } from './runner';
import { seed } from './seed';

export type Letter = 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G' | 'H' | 'I';
import type { ChapterKey } from '../chapters';
export { STORY_CHAPTERS, type ChapterKey } from '../chapters';

/** 시간표 블록 종류: 직접 예약 / 대기로 새로 들어옴 / 대기로 옮겨옴 / 당김 / 타임딜 */
export type BlockKind = 'direct' | 'waitlist' | 'moved' | 'pulled' | 'timedeal';
export type StoryBlock = { id: number; resourceId: number; startAt: Ms; endAt: Ms; who: Letter; kind: BlockKind; checkedIn: boolean; discountPct: number };
export type StoryGone = { resourceId: number; startAt: Ms; who: Letter; why: 'CANCEL' | 'NO_RECONFIRM' | 'NO_SHOW' };
export type StoryWait = { who: Letter; rank: 1 | 2; resourceId: number; startAt: Ms; sourceResourceId: number | null; sourceStartAt: Ms | null };
export type StoryVacancy = { id: number; resourceId: number; startAt: Ms; endAt: Ms; stage: string; reason: string };
export type StoryOffer = { who: Letter; resourceId: number; startAt: Ms; expiresAt: Ms; pull: boolean };
export type StorySms = { to: Letter; kind: string; body: string };
export type SlotRef = { resourceId: number; startAt: Ms; endAt?: Ms };
/** 그 단계에서 손님 휴대폰에 보이는 화면 한 장. 한 단계에 여러 장이면 차례로 보여 준다. */
export type Scene =
  | { who: Letter; kind: 'grid'; intent: 'book' | 'wait'; focus: SlotRef; taken: SlotRef[] }
  | ({ who: Letter; kind: 'book'; rank2?: SlotRef } & SlotRef)
  | ({ who: Letter; kind: 'wait' } & SlotRef)
  | ({ who: Letter; kind: 'me' } & SlotRef)
  | { who: Letter; kind: 'sms'; tone: 'offer' | 'reconfirm' | 'cancel' | 'noshow'; body: string }
  | ({ who: Letter; kind: 'offer'; from?: SlotRef; expiresAt: Ms } & SlotRef)
  | ({ who: Letter; kind: 'reconfirm'; answer: 'YES' | null; deadline: Ms } & SlotRef)
  | ({ who: Letter; kind: 'pull'; from: SlotRef; discountPct: number; expiresAt: Ms } & SlotRef)
  | ({ who: Letter; kind: 'deal'; endAt: Ms; discountPct: number } & SlotRef)
  | ({ who: Letter; kind: 'qr' } & SlotRef)
  | { who: Letter; kind: 'done'; title: string; body: string };

export type StoryKpi = {
  booked: number;
  waiting: number;
  open: number;
  filled: number;
  /** 되찾은 매출(이용 전 예정분 포함, 당김 할인 차감) */
  recovered: number;
  sms: number;
  noShows: number;
};

export type StoryStep = {
  key: string;
  chapter: ChapterKey;
  title: string;
  owner: string;
  actor: Letter;
  focus: SlotRef;
  now: Ms;
  blocks: StoryBlock[];
  gone: StoryGone[];
  waits: StoryWait[];
  vacancies: StoryVacancy[];
  offers: StoryOffer[];
  sms: StorySms[];
  kpi: StoryKpi;
  scenes: Scene[];
};

/** 하루 정산: 비었던 칸마다 무엇으로 다시 채웠고 얼마를 되찾았나 */
export type RecoveryRow = {
  resourceId: number;
  startAt: Ms;
  endAt: Ms;
  reason: string;
  lostBy: Letter | null;
  filledBy: Letter | null;
  via: string;
  /** 되찾은 매출(원). 예약을 옮긴 것은 0, 당김 할인은 음수 */
  amount: number;
};

export type OwnerStory = {
  storeName: string;
  verticalLabel: string;
  hourlyPrice: number;
  resources: { id: number; name: string }[];
  from: Ms;
  to: Ms;
  cast: { letter: Letter; name: string }[];
  steps: StoryStep[];
  summary: {
    rows: RecoveryRow[];
    recovered: Recovered;
    sms: number;
    ownerActions: number;
    vacancies: number;
    filled: number;
    endAt: Ms;
  };
};

const CAST: { letter: Letter; name: string; phone: string }[] = [
  { letter: 'A', name: '안지호', phone: '01070000001' },
  { letter: 'B', name: '배수아', phone: '01070000002' },
  { letter: 'C', name: '차민준', phone: '01070000003' },
  { letter: 'D', name: '도윤서', phone: '01070000004' },
  { letter: 'E', name: '은하준', phone: '01070000005' },
  { letter: 'F', name: '표다인', phone: '01070000006' },
  { letter: 'G', name: '길태오', phone: '01070000007' },
  { letter: 'H', name: '한서진', phone: '01070000008' },
  { letter: 'I', name: '임채윤', phone: '01070000009' },
];
const CODE = '123456';
const SLUG = 'practice';

/** 시드 매장·자원은 남기고 예약 관련 데이터만 지워 빈 시간표에서 시작한다(FK 순서). */
function clearBookings(db: Db) {
  for (const t of ['offer', 'waitlist', 'slot_hold', 'vacancy', 'message', 'event_log', 'reservation', 'customer']) {
    db.prepare(`DELETE FROM ${t}`).run();
  }
}

const KIND_OF = (r: ReservationRow): BlockKind =>
  r.source === 'TIMEDEAL' ? 'timedeal' : r.source === 'PULL' ? 'pulled' : r.source === 'WAITLIST' ? (r.movedFromStart !== null ? 'moved' : 'waitlist') : 'direct';

const billingItem = (r: ReservationRow): BillingReservation => ({
  id: r.id, source: r.source, status: r.status, movedFromStart: r.movedFromStart, discountPct: r.discountPct, startAt: r.startAt, endAt: r.endAt,
});

export function buildOwnerStory(realNow: Ms = Date.now()): OwnerStory {
  const db = openDb(':memory:');
  try {
    seed(db, realNow);
    clearBookings(db);
    const start = sync(db);
    const store = getStoreBySlug(db, SLUG)!;
    const rooms = getResources(db, store.id);
    const R = Object.fromEntries(rooms.map((r) => [r.name, r.id])) as Record<string, number>;
    const base = start - 12 * HOUR; // 시드 시계는 오늘 12:00
    const at = (h: number, m = 0) => base + h * HOUR + m * MIN;
    const goto = (h: number, m = 0) => advanceClock(db, at(h, m) - clockNow(db));
    const hourly = store.vertical.hourlyPrice;

    const byPhone = new Map(CAST.map((c) => [c.phone, c.letter]));
    const phoneOfCustomer = new Map<number, string>();
    const letterOf = (customerId: number): Letter => {
      let phone = phoneOfCustomer.get(customerId);
      if (!phone) {
        phone = (db.prepare('SELECT phone FROM customer WHERE id = ?').get(customerId) as { phone: string }).phone;
        phoneOfCustomer.set(customerId, phone);
      }
      return byPhone.get(phone)!;
    };
    const person = (l: Letter) => CAST.find((c) => c.letter === l)!;
    const name = (id: number) => rooms.find((r) => r.id === id)!.name;
    const slot = (rid: number, h: number) => `${name(rid)} ${fmtTime(at(h))}`;
    let lastMsg = 0;
    const steps: StoryStep[] = [];
    let chapter: ChapterKey = 'book';

    const ref = (rid: number, h: number, m = 0): SlotRef => ({ resourceId: rid, startAt: at(h, m) });
    const today = () => findReservations(db, 'r.store_id = ?', [store.id]);
    /** 행동 직전 시간표: 이미 찬 칸 */
    const taken = (): SlotRef[] =>
      today().filter((r) => r.status === 'CONFIRMED' || r.status === 'CHECKED_IN').map((r) => ({ resourceId: r.resourceId, startAt: r.startAt }));
    const mine = (l: Letter, rid: number, h: number) =>
      today().find((r) => letterOf(r.customerId) === l && r.resourceId === rid && r.startAt === at(h) && r.status === 'CONFIRMED')!;
    const pendingOffer = (l: Letter) =>
      db.prepare(`SELECT v.resource_id resourceId, v.start_at startAt, v.end_at endAt, o.expires_at expiresAt, o.token, o.discount_pct discountPct, o.reservation_id rid
                  FROM offer o JOIN vacancy v ON v.id = o.vacancy_id JOIN customer c ON c.id = o.customer_id WHERE c.phone = ? AND o.status = 'PENDING'`)
        .get(person(l).phone) as SlotRef & { endAt: Ms; expiresAt: Ms; token: string; discountPct: number; rid: number | null };
    const lastSmsTo = (l: Letter, kind: string) =>
      (db.prepare('SELECT body FROM message WHERE phone = ? AND kind = ? ORDER BY id DESC LIMIT 1').get(person(l).phone, kind) as { body: string } | undefined)?.body ?? '';

    const snap = (key: string, actor: Letter, focus: SlotRef, title: string, owner: string, scenes: Scene[]) => {
      const now = sync(db);
      const all = today();
      const blocks = all
        .filter((r) => r.status === 'CONFIRMED' || r.status === 'CHECKED_IN')
        .sort((a, b) => a.startAt - b.startAt || a.resourceId - b.resourceId)
        .map((r) => ({ id: r.id, resourceId: r.resourceId, startAt: r.startAt, endAt: r.endAt, who: letterOf(r.customerId), kind: KIND_OF(r), checkedIn: r.status === 'CHECKED_IN', discountPct: r.discountPct }));
      const gone = all
        .filter((r) => r.status === 'CANCELLED' || r.status === 'NO_SHOW')
        .map((r) => ({ resourceId: r.resourceId, startAt: r.startAt, who: letterOf(r.customerId), why: (r.status === 'NO_SHOW' ? 'NO_SHOW' : r.cancelReason === 'NO_RECONFIRM' ? 'NO_RECONFIRM' : 'CANCEL') as StoryGone['why'] }));
      const waits = (db.prepare(
        `SELECT w.customer_id c, w.rank, w.resource_id resourceId, w.start_at startAt, s.resource_id sr, s.start_at ss
         FROM waitlist w LEFT JOIN reservation s ON s.id = w.source_reservation_id
         WHERE w.store_id = ? AND w.status = 'ACTIVE' ORDER BY w.id`,
      ).all(store.id) as { c: number; rank: 1 | 2; resourceId: number; startAt: Ms; sr: number | null; ss: Ms | null }[])
        .map((w) => ({ who: letterOf(w.c), rank: w.rank, resourceId: w.resourceId, startAt: w.startAt, sourceResourceId: w.sr, sourceStartAt: w.ss }));
      const vacancies = db.prepare(
        `SELECT id, resource_id resourceId, start_at startAt, end_at endAt, stage, reason FROM vacancy
         WHERE store_id = ? AND status = 'OPEN' AND end_at - start_at >= ? ORDER BY id`,
      ).all(store.id, 15 * MIN) as StoryVacancy[];
      const offers = (db.prepare(
        `SELECT o.customer_id c, v.resource_id resourceId, v.start_at startAt, o.expires_at expiresAt, o.kind
         FROM offer o JOIN vacancy v ON v.id = o.vacancy_id WHERE v.store_id = ? AND o.status = 'PENDING' ORDER BY o.id`,
      ).all(store.id) as { c: number; resourceId: number; startAt: Ms; expiresAt: Ms; kind: string }[])
        .map((o) => ({ who: letterOf(o.c), resourceId: o.resourceId, startAt: o.startAt, expiresAt: o.expiresAt, pull: o.kind === 'PULL' }));
      const msgs = db.prepare('SELECT id, phone, kind, body FROM message WHERE id > ? ORDER BY id').all(lastMsg) as { id: number; phone: string; kind: string; body: string }[];
      if (msgs.length) lastMsg = msgs[msgs.length - 1].id;
      const sms = msgs.filter((m) => byPhone.has(m.phone)).map((m) => ({ to: byPhone.get(m.phone)!, kind: m.kind, body: m.body }));
      const filled = (db.prepare("SELECT COUNT(*) n FROM vacancy WHERE store_id = ? AND status = 'FILLED'").get(store.id) as { n: number }).n;
      const rec = recovered(all.map(billingItem), hourly, now);
      const smsTotal = (db.prepare('SELECT COUNT(*) n FROM message').get() as { n: number }).n;
      steps.push({
        key, chapter, actor, focus, title, owner, now, blocks, gone, waits, vacancies, offers, sms, scenes,
        kpi: {
          booked: blocks.length,
          waiting: new Set(waits.map((w) => w.who)).size,
          open: vacancies.length,
          filled,
          recovered: rec.net + rec.pendingRevenue,
          sms: smsTotal,
          noShows: all.filter((r) => r.status === 'NO_SHOW').length,
        },
      });
    };

    const done = (who: Letter, title: string, body: string): Scene => ({ who, kind: 'done', title, body });
    const book = (l: Letter, rid: number, h: number) =>
      bookSlot(db, { storeSlug: SLUG, resourceId: rid, startAt: at(h), hours: 1, name: person(l).name, phone: person(l).phone, code: CODE });
    const bookStep = (l: Letter, rid: number, h: number, key: string, title: string, owner: string) => {
      const before = taken();
      book(l, rid, h);
      snap(key, l, ref(rid, h), title, owner, [
        { who: l, kind: 'grid', intent: 'book', focus: ref(rid, h), taken: before },
        { who: l, kind: 'book', ...ref(rid, h) },
        done(l, '예약이 확정되었어요', `${slot(rid, h)} · 확정 문자를 보냈어요`),
      ]);
    };
    const checkin = (l: Letter) => checkinWithQr(db, { qrToken: makeQrToken(store.id, clockNow(db), qrSecret(db)), phone: person(l).phone, code: CODE });
    const reconfirmYes = (l: Letter, rid: number, h: number) => respondReconfirm(db, mine(l, rid, h).reconfirmToken!, 'YES');

    const A = R['A룸'], B = R['B룸'], C = R['C룸'];

    // ───── 1. 문자 링크 예약 (12:00) ─────
    bookStep('A', A, 15, 'A-book', 'A 손님 예약',
      `가게 인스타·네이버 플레이스에 걸어 둔 예약 링크로 ${slot(A, 15)}이 들어왔어요. 앱 설치도, 회원가입도 없어요.`);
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
      `15시는 세 방이 모두 찼어요. E 손님은 돌아가는 대신 ${slot(C, 15)}에 1순위 대기를 걸었어요.`, [
        { who: 'E', kind: 'grid', intent: 'wait', focus: ref(C, 15), taken: before },
        { who: 'E', kind: 'wait', ...ref(C, 15) },
        done('E', '1순위 대기 등록', `${slot(C, 15)} 자리가 나면 문자로 알려드려요`),
      ]);

    before = taken();
    book('F', B, 20);
    book('G', C, 17);
    snap('FG-book', 'F', ref(B, 20), 'F·G 손님: 저녁·오후 예약',
      `F 손님이 ${slot(B, 20)}, G 손님이 ${slot(C, 17)}을 예약했어요. 오늘 예약은 모두 문자 링크로 들어왔고, 사장님은 전화를 한 통도 받지 않았어요.`, [
        { who: 'F', kind: 'grid', intent: 'book', focus: ref(B, 20), taken: before },
        { who: 'F', kind: 'book', ...ref(B, 20) },
        done('F', '예약이 확정되었어요', `${slot(B, 20)} · 확정 문자를 보냈어요`),
      ]);

    // ───── 2. 빈자리 연쇄 회수 (12:10~) ─────
    chapter = 'chain';
    goto(12, 10);
    cancelByCustomer(db, { phone: person('A').phone, reservationId: mine('A', A, 15).id });
    snap('A-cancel', 'A', ref(A, 15), 'A 손님 취소 → 공실 → D에게 문자',
      `A 손님이 취소해서 ${slot(A, 15)}이 비었어요. 이 칸을 2순위로 기다리던 D 손님에게만 문자가 나갔어요(동시에 여러 명에게 보내지 않아요).`, [
        { who: 'A', kind: 'me', ...ref(A, 15) },
        done('A', '예약이 취소되었어요', `${slot(A, 15)} · 사장님께 전화할 필요 없어요`),
        { who: 'D', kind: 'sms', tone: 'offer', body: lastSmsTo('D', 'OFFER') },
      ]);

    goto(12, 13);
    let o = pendingOffer('D');
    acceptOffer(db, o.token);
    snap('D-move', 'D', ref(A, 15), 'D 손님 이동 → 원래 칸이 다시 열림 → E에게 문자',
      `D 손님이 문자 링크로 확정해서 ${name(A)} 15시로 옮겼어요. D의 1순위였던 ${slot(C, 15)}가 풀렸고, 그 칸을 1순위로 기다리던 E 손님에게 문자가 나갔어요.`, [
        { who: 'D', kind: 'offer', resourceId: o.resourceId, startAt: o.startAt, expiresAt: o.expiresAt, from: ref(C, 15) },
        done('D', '변경이 확정되었어요', `${slot(A, 15)}로 옮겼어요 · ${slot(C, 15)} 예약은 자동 취소`),
        { who: 'E', kind: 'sms', tone: 'offer', body: lastSmsTo('E', 'OFFER') },
      ]);

    goto(12, 16);
    o = pendingOffer('E');
    acceptOffer(db, o.token);
    snap('E-fill', 'E', ref(C, 15), 'E 손님 확정 → 모든 칸이 다시 참',
      `E 손님이 확정해서 ${name(C)} 15시도 채워졌어요. 취소 1건이 연쇄로 이어져 2칸이 다시 찼고, 사장님은 아무것도 하지 않았어요.`, [
        { who: 'E', kind: 'offer', resourceId: o.resourceId, startAt: o.startAt, expiresAt: o.expiresAt },
        done('E', '예약이 확정되었어요', `${slot(C, 15)} · 기다린 보람이 있었어요`),
      ]);

    // ───── 3. 노쇼 예방: 재확인 (13:00~) ─────
    chapter = 'reconfirm';
    goto(13, 0);
    const deadlineB = at(15) - store.settings.reconfirmDeadlineMinutes * MIN;
    snap('B-reconfirm', 'B', ref(B, 15), '재확인 문자: "오시나요?"',
      `15시 예약 ${store.settings.reconfirmHoursBefore}시간 전, B 손님에게 재확인 문자가 자동으로 나갔어요. ${fmtTime(deadlineB)}까지 응답이 없으면 자동 취소돼요. (D·E는 방금 직접 확정해서 재확인을 건너뛰어요)`, [
        { who: 'B', kind: 'sms', tone: 'reconfirm', body: lastSmsTo('B', 'RECONFIRM') },
        { who: 'B', kind: 'reconfirm', ...ref(B, 15), answer: null, deadline: deadlineB },
      ]);

    goto(13, 30);
    snap('B-autocancel', 'B', ref(B, 15), '무응답 자동 취소 → 같은 방 저녁 손님에게 당김 제안',
      `B 손님이 ${fmtTime(deadlineB)}까지 답하지 않아 예약이 자동 취소됐어요. ${slot(B, 15)}를 기다리는 대기자가 없어서, 같은 방 20시 손님 F에게 "${store.settings.pullDiscountPct}% 할인, 15시로 앞당기기"를 제안했어요.`, [
        { who: 'B', kind: 'sms', tone: 'cancel', body: lastSmsTo('B', 'CANCEL') },
        { who: 'F', kind: 'sms', tone: 'offer', body: lastSmsTo('F', 'OFFER') },
      ]);

    // ───── 4. 유휴시간 수익화: 당김 → 타임딜 (13:35~) ─────
    chapter = 'idle';
    goto(13, 35);
    o = pendingOffer('F');
    acceptOffer(db, o.token);
    snap('F-pull', 'F', ref(B, 15), 'F 손님 당김 확정 → 비게 된 20시는 바로 타임딜',
      `F 손님이 ${store.settings.pullDiscountPct}% 할인을 받고 15시로 앞당겼어요. 이번엔 ${slot(B, 20)}이 비었는데, 당김을 또 하면 끝없이 이어지므로 연쇄 당김 없이 바로 타임딜로 공개했어요.`, [
        { who: 'F', kind: 'pull', ...ref(B, 15), from: ref(B, 20), discountPct: o.discountPct, expiresAt: o.expiresAt },
        done('F', '예약을 앞당겼어요', `${slot(B, 15)} · 현장에서 ${o.discountPct}% 할인`),
      ]);

    goto(13, 50);
    const deal20 = db.prepare("SELECT id FROM vacancy WHERE store_id = ? AND resource_id = ? AND status = 'OPEN' AND stage = 'TIMEDEAL'").get(store.id, B) as { id: number };
    bookTimedeal(db, { vacancyId: deal20.id, hours: 1, name: person('H').name, phone: person('H').phone, code: CODE });
    snap('H-deal', 'H', ref(B, 20), '새 손님 H가 타임딜로 20시 예약',
      `예약 페이지 맨 위 "오늘 타임딜"에서 H 손님이 ${slot(B, 20)}을 바로 예약했어요. 취소·무응답으로 비었던 칸이 새 손님 매출로 바뀌었어요.`, [
        { who: 'H', kind: 'deal', ...ref(B, 20), endAt: at(21), discountPct: 0 },
        done('H', '타임딜 예약 확정', `${slot(B, 20)} · 확정 문자를 보냈어요`),
      ]);

    // ───── 5. 방문 확인 · 노쇼 (14:00~) ─────
    chapter = 'visit';
    goto(14, 0);
    reconfirmYes('C', A, 16);
    snap('C-yes', 'C', ref(A, 16), 'C 손님 "갈게요" 응답',
      `16시 손님 C는 재확인 문자에 "갈게요"를 눌렀어요. 응답한 예약은 그대로 유지돼요.`, [
        { who: 'C', kind: 'sms', tone: 'reconfirm', body: lastSmsTo('C', 'RECONFIRM') },
        { who: 'C', kind: 'reconfirm', ...ref(A, 16), answer: 'YES', deadline: at(16) - store.settings.reconfirmDeadlineMinutes * MIN },
        done('C', '확인했어요', '이따 뵐게요!'),
      ]);

    goto(14, 55);
    checkin('D');
    checkin('E');
    checkin('F');
    snap('checkin', 'D', ref(A, 15), '15시 손님 D·E·F, 매장 QR로 체크인',
      `카운터 태블릿의 QR(30초마다 바뀜)을 찍고 번호만 입력하면 방문이 확인돼요. 캡처한 QR이나 지난 QR은 통하지 않아요.`, [
        { who: 'D', kind: 'qr', ...ref(A, 15) },
        done('D', '체크인되었어요', `${slot(A, 15)} · 방문 확인 완료`),
      ]);

    goto(15, 0);
    reconfirmYes('G', C, 17);
    goto(15, 55);
    checkin('C');
    goto(17, 15);
    snap('G-noshow', 'G', ref(C, 17), 'G 손님 노쇼 → 자동 판정 → 남은 시간 즉시 타임딜',
      `G 손님은 15시 재확인에 "갈게요"라고 답했지만 17:${String(store.settings.noShowMinutes).padStart(2, '0')}까지 체크인이 없어 노쇼로 자동 판정됐어요(누적 1회, ${store.settings.noShowLimit}회면 예약 제한). 남은 시간은 대기자에게 제안할 여유가 없어 바로 타임딜로 열렸어요.`, [
        { who: 'G', kind: 'sms', tone: 'noshow', body: lastSmsTo('G', 'NOSHOW') },
      ]);

    goto(17, 20);
    const deal17 = db.prepare("SELECT id, end_at e FROM vacancy WHERE store_id = ? AND resource_id = ? AND status = 'OPEN' AND stage = 'TIMEDEAL' ORDER BY id DESC").get(store.id, C) as { id: number; e: Ms };
    bookTimedeal(db, { vacancyId: deal17.id, hours: 1, name: person('I').name, phone: person('I').phone, code: CODE });
    snap('I-deal', 'I', { ...ref(C, 17, 20), endAt: deal17.e }, '근처 손님 I가 노쇼 자리를 타임딜로',
      `근처에 있던 I 손님이 ${name(C)} 17:20~${fmtEnd(deal17.e)}을 타임딜로 잡았어요. 노쇼로 날아갈 뻔한 시간이 다시 매출이 됐어요.`, [
        { who: 'I', kind: 'deal', ...ref(C, 17, 20), endAt: deal17.e, discountPct: 0 },
        done('I', '타임딜 예약 확정', `${name(C)} 17:20~${fmtEnd(deal17.e)}`),
      ]);

    // ───── 하루 마감(정산 패널용): 남은 손님 응답·체크인 후 21시까지 ─────
    goto(17, 22);
    checkin('I');
    goto(18, 0);
    reconfirmYes('H', B, 20);
    goto(19, 55);
    checkin('H');
    const endAt = goto(21, 0);

    const all = today();
    const roots = db.prepare(
      `SELECT id, resource_id resourceId, start_at startAt, end_at endAt, reason, source_reservation_id src, created_at createdAt
       FROM vacancy WHERE store_id = ? AND parent_id IS NULL ORDER BY id`,
    ).all(store.id) as { id: number; resourceId: number; startAt: Ms; endAt: Ms; reason: string; src: number | null; createdAt: Ms }[];
    const VIA: Record<BlockKind, string> = { waitlist: '1순위 대기 확정', moved: '2순위 대기 이동', pulled: '당김 할인', timedeal: '타임딜', direct: '직접 예약' };
    const rows: RecoveryRow[] = roots.map((v) => {
      const lost = all.find((r) => r.id === v.src);
      const filler = all.find(
        (r) => r.id !== v.src && r.resourceId === v.resourceId && r.startAt < v.endAt && r.endAt > v.startAt && r.source !== 'DIRECT' &&
          (r.status === 'CHECKED_IN' || r.status === 'CONFIRMED'),
      );
      const kind = filler ? KIND_OF(filler) : null;
      const amount = filler ? (kind === 'pulled' ? -recovered([billingItem(filler)], hourly, endAt).discountCost : recovered([billingItem(filler)], hourly, endAt).net) : 0;
      return {
        resourceId: v.resourceId, startAt: v.startAt, endAt: v.endAt, reason: REASON_LABEL[v.reason] ?? v.reason,
        lostBy: lost ? letterOf(lost.customerId) : null, filledBy: filler ? letterOf(filler.customerId) : null,
        via: kind ? VIA[kind] : '채우지 못함', amount,
      };
    });
    const vacancyCount = roots.length;
    const filledRoots = rows.filter((r) => r.filledBy).length;

    return {
      storeName: store.name,
      verticalLabel: verticalOf(store.vertical.key).label,
      hourlyPrice: hourly,
      resources: rooms.map((r) => ({ id: r.id, name: r.name })),
      from: at(14),
      to: at(21),
      cast: CAST.map(({ letter, name }) => ({ letter, name })),
      steps,
      summary: {
        rows,
        recovered: recovered(all.map(billingItem), hourly, endAt),
        sms: (db.prepare('SELECT COUNT(*) n FROM message').get() as { n: number }).n,
        ownerActions: 0,
        vacancies: vacancyCount,
        filled: filledRoots,
        endAt,
      },
    };
  } finally {
    db.close();
  }
}
