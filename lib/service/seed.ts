// 시드 데이터: 매장 3곳(연습실·미용실·식당), 고객 8명, 오늘·내일 예약, 대기, 이번 주 공실 이력.
// 데모 시계는 실제 오늘 날짜(KST)의 12:00에 정지 상태로 맞춘다. README 시나리오가 이 데이터를 전제로 한다.
import type { Db } from '../db';
import { DEFAULT_SETTINGS, HOUR, MIN, type Ms } from '../engine';
import { DAY, kstDayStart } from '../engine/time';
import { VERTICALS, type VerticalKey } from '../verticals';
import { hourSlots, newToken, qrSecret, sendMessage, setMeta } from './repo';
import { processUntil } from './runner';

const TABLES = ['offer', 'waitlist', 'slot_hold', 'vacancy', 'message', 'event_log', 'reservation', 'resource', 'customer', 'store'];

export const SEED_PHONES = {
  minsu: '01011112222',
  jieun: '01022223333',
  seoyeon: '01033334444',
  gildong: '01044445555',
  yujin: '01055556666',
  haneul: '01066667777',
  junho: '01077778888',
  gildong2: '01088881234',
} as const;

export function seed(db: Db, realNow: Ms = Date.now()): Ms {
  const D = kstDayStart(realNow);
  const T0 = D + 12 * HOUR;
  const at = (h: number, m = 0, day = 0) => D + day * DAY + h * HOUR + m * MIN;

  db.transaction(() => {
    for (const t of TABLES) db.prepare(`DELETE FROM ${t}`).run();
    qrSecret(db);
    setMeta(db, 'clock_frozen', String(T0));
    setMeta(db, 'clock_offset', '0');
    setMeta(db, 'engine_cursor', String(T0));

    // ── 고객 ──
    const cust: Record<keyof typeof SEED_PHONES, number> = {} as never;
    const names: Record<keyof typeof SEED_PHONES, [string, number]> = {
      minsu: ['김민수', 0], jieun: ['이지은', 0], seoyeon: ['박서연', 1], gildong: ['홍길동', 0],
      yujin: ['최유진', 0], haneul: ['강하늘', 0], junho: ['오준호', 3], gildong2: ['홍길동', 0],
    };
    for (const [k, [name, ns]] of Object.entries(names) as [keyof typeof SEED_PHONES, [string, number]][]) {
      cust[k] = Number(db.prepare('INSERT INTO customer (phone, name, no_show_count) VALUES (?, ?, ?)').run(SEED_PHONES[k], name, ns).lastInsertRowid);
    }

    // ── 매장 ──
    const mkStore = (slug: string, name: string, v: VerticalKey, resources: [string, number | null][]) => {
      const vt = VERTICALS[v];
      const id = Number(db.prepare('INSERT INTO store (slug, name, vertical, open_hour, close_hour, settings) VALUES (?, ?, ?, ?, ?, ?)')
        .run(slug, name, v, vt.openHour, vt.closeHour, JSON.stringify({ ...DEFAULT_SETTINGS, ...vt.settings })).lastInsertRowid);
      const rids = resources.map(([rn, cap], i) =>
        Number(db.prepare('INSERT INTO resource (store_id, name, capacity, sort) VALUES (?, ?, ?, ?)').run(id, rn, cap, i).lastInsertRowid));
      return { id, rids };
    };
    const P = mkStore('practice', '칸칸 연습실 합정', 'practice', [['A룸', null], ['B룸', null], ['C룸', null]]);
    const S = mkStore('salon', '칸칸 헤어 성수', 'salon', [['원장 지수', null], ['실장 민호', null]]);
    const R = mkStore('bistro', '칸칸 비스트로 연남', 'restaurant', [['창가 2인석', 2], ['홀 4인석', 4], ['룸 6인석', 6]]);

    const created = T0 - 3 * DAY;
    const res = (
      store: number, c: number, rid: number, s: Ms, e: Ms,
      o: { status?: string; sent?: number; reconfirmed?: boolean; menu?: string; party?: number; source?: string; cancel?: string; checkedIn?: Ms } = {},
    ) => {
      const status = o.status ?? 'CONFIRMED';
      const id = Number(db.prepare(
        `INSERT INTO reservation (store_id, customer_id, resource_id, start_at, end_at, status, source, cancel_reason, menu, party_size,
          reconfirm_sent, reconfirmed, reconfirm_token, checked_in_at, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      ).run(store, c, rid, s, e, status, o.source ?? 'SEED', o.cancel ?? null, o.menu ?? null, o.party ?? null, o.sent ?? 0,
        o.reconfirmed ? 1 : 0, newToken(), o.checkedIn ?? null, created).lastInsertRowid);
      if (status === 'CONFIRMED' || status === 'CHECKED_IN') {
        for (const t of hourSlots(s, e)) db.prepare('INSERT INTO slot_hold (resource_id, slot_start, reservation_id) VALUES (?,?,?)').run(rid, t, id);
      }
      return id;
    };
    const today = { sent: 1, reconfirmed: true }; // 어제 저녁 재확인 문자에 "갑니다" 응답함
    const [A, B, C] = P.rids;

    // ── 연습실 오늘 ──
    res(P.id, cust.minsu, A, at(14), at(16), today);        // 시나리오 1: 이 예약이 취소된다
    res(P.id, cust.jieun, A, at(16), at(18), today);
    res(P.id, cust.gildong2, A, at(18), at(19), today);
    res(P.id, cust.haneul, B, at(13), at(14), today);       // 시나리오 4: 체크인 없이 13:15 → 노쇼
    res(P.id, cust.seoyeon, B, at(15), at(16), { sent: 1 }); // 시나리오 3: 재확인 무응답 → 13:00 2차 문자, 13:30 자동 취소
    res(P.id, cust.jieun, B, at(19), at(21), today);
    res(P.id, cust.gildong, C, at(14), at(16), today);      // 시나리오 2: 취소 → 19시 최유진에게 당김 제안
    res(P.id, cust.yujin, C, at(19), at(20), today);
    res(P.id, cust.haneul, C, at(21), at(22), today);       // 연쇄 당김 금지 확인용(19시가 비어도 당겨지지 않음)
    // ── 연습실 내일(오늘 20:00에 전날 재확인 문자) ──
    res(P.id, cust.minsu, A, at(15, 0, 1), at(17, 0, 1));
    res(P.id, cust.yujin, B, at(11, 0, 1), at(12, 0, 1));
    res(P.id, cust.seoyeon, C, at(18, 0, 1), at(20, 0, 1));

    // ── 미용실 오늘 ──
    const [JS, MH] = S.rids;
    res(S.id, cust.gildong, JS, at(14), at(16), { ...today, menu: '펌' });
    res(S.id, cust.gildong2, JS, at(17), at(18), { ...today, menu: '커트' });
    res(S.id, cust.jieun, MH, at(15), at(17), { ...today, menu: '염색' });
    res(S.id, cust.yujin, MH, at(18), at(19), { ...today, menu: '커트' });
    // ── 식당 오늘 ──
    const [T2, T4, T6] = R.rids;
    res(R.id, cust.seoyeon, T4, at(13), at(14), { ...today, party: 3 });
    res(R.id, cust.minsu, T2, at(18), at(20), { ...today, party: 2 });
    res(R.id, cust.haneul, T4, at(18), at(20), { ...today, party: 4 });
    res(R.id, cust.gildong2, T6, at(19), at(21), { ...today, party: 6 });

    // ── 대기 ──
    const wait = (store: number, c: number, group: number | null, rank: number, rid: number, s: Ms, e: Ms, extra: { menu?: string; party?: number } = {}) => {
      const id = Number(db.prepare(
        `INSERT INTO waitlist (store_id, customer_id, group_id, rank, resource_id, start_at, end_at, status, consent, menu, party_size, created_at)
         VALUES (?,?,?,?,?,?,?, 'ACTIVE', 1, ?, ?, ?)`,
      ).run(store, c, group ?? 0, rank, rid, s, e, extra.menu ?? null, extra.party ?? null, T0 - 2 * HOUR).lastInsertRowid);
      if (group === null) db.prepare('UPDATE waitlist SET group_id = ? WHERE id = ?').run(id, id);
      return id;
    };
    const g1 = wait(P.id, cust.yujin, null, 1, A, at(15, 0, 1), at(16, 0, 1));
    wait(P.id, cust.yujin, g1, 2, A, at(16, 0, 1), at(17, 0, 1));
    wait(S.id, cust.haneul, null, 1, JS, at(14), at(15), { menu: '커트' });
    wait(R.id, cust.jieun, null, 1, T4, at(18), at(20), { party: 4 });

    // ── 이번 주 공실 이력(요약 카드용, 어제) ──
    const pastVac = (store: number, rid: number, s: Ms, e: Ms, reason: string, status: string, filledBy: string | null, minutes: number, parent: number | null = null) => {
      const id = Number(db.prepare(
        `INSERT INTO vacancy (store_id, resource_id, start_at, end_at, reason, stage, pull_used, status, parent_id, filled_by, filled_minutes, created_at, closed_at)
         VALUES (?,?,?,?,?, 'TIMEDEAL', 0, ?, ?, ?, ?, ?, ?)`,
      ).run(store, rid, s, e, reason, status, parent, filledBy, minutes, s - 3 * HOUR, s).lastInsertRowid);
      db.prepare('UPDATE vacancy SET root_id = COALESCE(?, ?) WHERE id = ?').run(parent, id, id);
      return id;
    };
    pastVac(P.id, A, at(18, 0, -1), at(20, 0, -1), 'CUSTOMER_CANCEL', 'FILLED', 'WAITLIST', 120);
    pastVac(P.id, B, at(13, 15, -1), at(14, 0, -1), 'NO_SHOW', 'EXPIRED', null, 0);
    pastVac(P.id, C, at(16, 0, -1), at(17, 0, -1), 'CUSTOMER_CANCEL', 'FILLED', 'PULL', 60);
    pastVac(P.id, C, at(20, 0, -1), at(21, 0, -1), 'PULLED_FORWARD', 'FILLED', 'TIMEDEAL', 60);
    pastVac(S.id, MH, at(11, 0, -1), at(12, 0, -1), 'NO_RECONFIRM', 'FILLED', 'WAITLIST', 60);
    pastVac(R.id, T2, at(19, 0, -1), at(21, 0, -1), 'NO_SHOW', 'EXPIRED', null, 0);
    // 위 공실을 실제로 채운 예약(어제, 이용 완료) → 이번 달 칸칸 요금 계산에 쓰인다
    res(P.id, cust.jieun, A, at(18, 0, -1), at(20, 0, -1), { status: 'CHECKED_IN', source: 'WAITLIST', checkedIn: at(18, 0, -1) }); // 새 손님: 청구
    const pulledRes = res(P.id, cust.haneul, C, at(16, 0, -1), at(17, 0, -1), { status: 'CHECKED_IN', source: 'PULL', checkedIn: at(16, 0, -1) });
    db.prepare('UPDATE reservation SET moved_from_start = ?, discount_pct = 5 WHERE id = ?').run(at(20, 0, -1), pulledRes); // 당김: 0원
    const dealRes = res(P.id, cust.yujin, C, at(20, 0, -1), at(21, 0, -1), { status: 'CHECKED_IN', source: 'TIMEDEAL', checkedIn: at(20, 0, -1) });
    db.prepare('UPDATE reservation SET discount_pct = 30 WHERE id = ?').run(dealRes); // 타임딜 30% 할인: 청구

    // 박서연은 어제(전날) 재확인 문자를 받고 아직 응답하지 않았다
    sendMessage(db, {
      storeId: P.id, phone: SEED_PHONES.seoyeon, kind: 'RECONFIRM', now: at(20, 0, -1),
      link: `/reconfirm/${(db.prepare('SELECT reconfirm_token t FROM reservation WHERE customer_id = ? AND resource_id = ?').get(cust.seoyeon, B) as { t: string }).t}`,
      body: '[칸칸 연습실 합정] 내일 15:00~16:00 B룸 예약, 오시나요? 13:30까지 응답이 없으면 자동 취소돼요.',
    });
  }).immediate();

  processUntil(db, T0);
  return T0;
}

/** DB가 비어 있으면 시드한다(첫 실행) */
export function ensureSeeded(db: Db) {
  const n = (db.prepare('SELECT COUNT(*) n FROM store').get() as { n: number }).n;
  if (n === 0) seed(db);
}
