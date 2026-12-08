// 서비스 계층 통합 테스트: 실제 SQLite 파일 DB로 README 데모 시나리오 1~5와 동시 수락 경합을 재현한다.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDb, type Db } from '@/lib/db';
import { HOUR, MIN, makeQrToken } from '@/lib/engine';
import {
  SEED_PHONES,
  acceptOffer,
  advanceClock,
  bookSlot,
  bookWithWaitlist,
  cancelByCustomer,
  checkinWithQr,
  clockNow,
  registerWaitlist,
  seed,
} from '@/lib/service';
import { DomainError } from '@/lib/service/errors';
import { findOffers, findReservations, findVacancies, getCustomerByPhone, getResources, getStoreBySlug, qrSecret } from '@/lib/service/repo';

// 2026-12-08 12:00 KST
const REAL_NOW = Date.UTC(2026, 11, 8, 3, 0);
const D = Date.UTC(2026, 11, 7, 15, 0);
const at = (h: number, m = 0) => D + h * HOUR + m * MIN;
const NEW_PHONE = '01099990000';

let dir: string;
let db: Db;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kankan-'));
  db = openDb(path.join(dir, 'test.db'));
  seed(db, REAL_NOW);
});
afterEach(() => {
  db.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

const rooms = () => Object.fromEntries(getResources(db, getStoreBySlug(db, 'practice')!.id).map((r) => [r.name, r.id]));
const resOf = (phone: string) => findReservations(db, 'r.customer_id = ?', [getCustomerByPhone(db, phone)!.id]);
const lastMessage = (phone: string) =>
  db.prepare('SELECT kind, body, link FROM message WHERE phone = ? ORDER BY id DESC LIMIT 1').get(phone) as { kind: string; body: string; link: string | null };
const tokenOf = (link: string | null) => link!.split('/').pop()!;

describe('시드', () => {
  it('데모 시계가 오늘 12:00에 정지해 있고 매장 3곳이 있다', () => {
    expect(clockNow(db)).toBe(at(12));
    expect(['practice', 'salon', 'bistro'].map((s) => getStoreBySlug(db, s)?.vertical.label)).toEqual(['연습실', '미용실', '식당']);
  });
});

describe('시나리오 1: 만석 슬롯 1순위 대기 → 취소 → 제안 → 변경 확정', () => {
  it('대기자에게 제안 문자가 가고 링크 한 번으로 확정된다', () => {
    const { A } = { A: rooms()['A룸'] };
    registerWaitlist(db, {
      storeSlug: 'practice', name: '테스트', phone: NEW_PHONE, code: '123456', consent: true, hours: 1,
      rank1: { resourceId: A, startAt: at(14) },
    });
    const minsu = resOf(SEED_PHONES.minsu).find((r) => r.startAt === at(14))!;
    cancelByCustomer(db, { phone: SEED_PHONES.minsu, reservationId: minsu.id });

    const msg = lastMessage(NEW_PHONE);
    expect(msg.kind).toBe('OFFER');
    expect(msg.link).toMatch(/^\/offer\//);

    acceptOffer(db, tokenOf(msg.link));
    const mine = resOf(NEW_PHONE);
    expect(mine).toEqual([expect.objectContaining({ resourceId: A, startAt: at(14), endAt: at(15), status: 'CONFIRMED', source: 'WAITLIST' })]);
    expect(lastMessage(NEW_PHONE).body).toContain('변경이 확정');
    // 같은 링크는 일회용
    expect(() => acceptOffer(db, tokenOf(msg.link))).toThrow(/이미 처리된/);
  });

  it('2순위로 이동하면 1순위 대기는 끝나고 원래 예약 슬롯은 RANK_MOVED 공실이 된다', () => {
    const { A, C } = { A: rooms()['A룸'], C: rooms()['C룸'] };
    // 이지은(A 16~18 보유자 아님, B 19~21 보유)이 B 19시 예약을 옮기려고 1순위 A 18시, 2순위 C 14시 대기
    const jieunB = resOf(SEED_PHONES.jieun).find((r) => r.startAt === at(19))!;
    registerWaitlist(db, {
      storeSlug: 'practice', name: '이지은', phone: SEED_PHONES.jieun, code: '123456', consent: true, hours: 1,
      rank1: { resourceId: A, startAt: at(18) }, rank2: { resourceId: C, startAt: at(14) }, sourceReservationId: jieunB.id,
    });
    const gildong = resOf(SEED_PHONES.gildong).find((r) => r.startAt === at(14))!;
    cancelByCustomer(db, { phone: SEED_PHONES.gildong, reservationId: gildong.id });
    const offer = lastMessage(SEED_PHONES.jieun);
    expect(offer.body).toContain('기존');
    acceptOffer(db, tokenOf(offer.link));

    const ws = db.prepare('SELECT rank, status FROM waitlist WHERE source_reservation_id = ? ORDER BY rank').all(jieunB.id);
    expect(ws).toEqual([{ rank: 1, status: 'VOIDED' }, { rank: 2, status: 'FULFILLED' }]);
    expect(findVacancies(db, 'source_reservation_id = ? AND reason = ?', [jieunB.id, 'RANK_MOVED'])).toHaveLength(1);
  });
});

describe('예약(1순위)하면서 2순위 대기 함께 걸기 / 대기 단독은 1순위만', () => {
  it('빈 칸 예약이 1순위, 함께 거는 대기는 2순위 하나. 2순위 자리가 나면 옮겨 가고 1순위였던 예약은 RANK_MOVED 공실이 된다', () => {
    const { A, C } = { A: rooms()['A룸'], C: rooms()['C룸'] };
    const r = bookWithWaitlist(db, {
      storeSlug: 'practice', resourceId: A, startAt: at(13), hours: 1, name: '테스트', phone: NEW_PHONE, code: '123456',
      waitlist: { consent: true, rank2: { resourceId: C, startAt: at(14) } },
    });
    expect(r.message).toMatch(/2순위/);
    const mine = resOf(NEW_PHONE);
    expect(mine).toEqual([expect.objectContaining({ resourceId: A, startAt: at(13), status: 'CONFIRMED' })]);
    const ws = db.prepare('SELECT rank, resource_id resourceId, start_at startAt, source_reservation_id src FROM waitlist WHERE source_reservation_id = ?').all(mine[0].id);
    expect(ws).toEqual([{ rank: 2, resourceId: C, startAt: at(14), src: mine[0].id }]);

    const gildong = resOf(SEED_PHONES.gildong).find((x) => x.startAt === at(14))!;
    cancelByCustomer(db, { phone: SEED_PHONES.gildong, reservationId: gildong.id });
    const offer = lastMessage(NEW_PHONE);
    expect(offer.kind).toBe('OFFER');
    acceptOffer(db, tokenOf(offer.link));

    const after = resOf(NEW_PHONE);
    expect(after.find((x) => x.status === 'CONFIRMED')).toMatchObject({ resourceId: C, startAt: at(14), endAt: at(15) });
    expect(findVacancies(db, 'source_reservation_id = ? AND reason = ?', [mine[0].id, 'RANK_MOVED'])).toHaveLength(1);
  });

  it('같은 칸을 1순위로 기다리는 사람이 2순위로 기다리는 사람보다 먼저 안내받는다', () => {
    const { A, C } = { A: rooms()['A룸'], C: rooms()['C룸'] };
    bookWithWaitlist(db, {
      storeSlug: 'practice', resourceId: A, startAt: at(13), hours: 1, name: '두번째', phone: NEW_PHONE, code: '123456',
      waitlist: { consent: true, rank2: { resourceId: C, startAt: at(14) } },
    });
    registerWaitlist(db, {
      storeSlug: 'practice', name: '첫번째', phone: '01098765432', code: '123456', consent: true, hours: 1,
      rank1: { resourceId: C, startAt: at(14) },
    });
    const gildong = resOf(SEED_PHONES.gildong).find((x) => x.startAt === at(14))!;
    cancelByCustomer(db, { phone: SEED_PHONES.gildong, reservationId: gildong.id });
    expect(lastMessage('01098765432').kind).toBe('OFFER');
    expect(lastMessage(NEW_PHONE).kind).not.toBe('OFFER');
  });

  it('대기 대상이 잘못되면 예약까지 함께 취소된다(원자성)', () => {
    const { A, B } = { A: rooms()['A룸'], B: rooms()['B룸'] };
    expect(() =>
      bookWithWaitlist(db, {
        storeSlug: 'practice', resourceId: A, startAt: at(13), hours: 1, name: '테스트', phone: NEW_PHONE, code: '123456',
        waitlist: { consent: true, rank2: { resourceId: B, startAt: at(17) } },
      }),
    ).toThrow(/바로 예약할 수 있어요/);
    expect(getCustomerByPhone(db, NEW_PHONE) ? resOf(NEW_PHONE) : []).toEqual([]);
  });

  it('대기 수신 동의가 없으면 예약도 되지 않는다', () => {
    const { A, C } = { A: rooms()['A룸'], C: rooms()['C룸'] };
    expect(() =>
      bookWithWaitlist(db, {
        storeSlug: 'practice', resourceId: A, startAt: at(13), hours: 1, name: '테스트', phone: NEW_PHONE, code: '123456',
        waitlist: { consent: false, rank2: { resourceId: C, startAt: at(14) } },
      }),
    ).toThrow(/수신 동의/);
    expect(getCustomerByPhone(db, NEW_PHONE) ? resOf(NEW_PHONE) : []).toEqual([]);
  });

  it('예약 없이 마감 칸만 대기할 때는 2순위를 걸 수 없다', () => {
    const { A, C } = { A: rooms()['A룸'], C: rooms()['C룸'] };
    expect(() =>
      registerWaitlist(db, {
        storeSlug: 'practice', name: '테스트', phone: NEW_PHONE, code: '123456', consent: true, hours: 1,
        rank1: { resourceId: A, startAt: at(14) }, rank2: { resourceId: C, startAt: at(14) },
      }),
    ).toThrow(/1순위만/);
  });
});

describe('시나리오 2: 대기자 없음 → 당김 제안(5%) → 수락 → 뒷 슬롯 공실, 연쇄 당김 없음', () => {
  it('뒷타임 예약자가 앞당기고, 비게 된 19시는 당김 없이 타임딜로 간다', () => {
    const gildong = resOf(SEED_PHONES.gildong).find((r) => r.startAt === at(14) && r.storeId === getStoreBySlug(db, 'practice')!.id)!;
    cancelByCustomer(db, { phone: SEED_PHONES.gildong, reservationId: gildong.id });

    const msg = lastMessage(SEED_PHONES.yujin);
    expect(msg.kind).toBe('OFFER');
    expect(msg.body).toContain('5% 할인');
    acceptOffer(db, tokenOf(msg.link));

    const yujin = resOf(SEED_PHONES.yujin).find((r) => r.source === 'PULL')!;
    expect(yujin).toMatchObject({ startAt: at(14), endAt: at(15), discountPct: 5, movedFromStart: at(19) });
    expect(lastMessage(SEED_PHONES.yujin).body).toContain('5% 할인');

    const freed = findVacancies(db, "reason = 'PULLED_FORWARD' AND status = 'OPEN'");
    expect(freed).toEqual([expect.objectContaining({ startAt: at(19), endAt: at(20), stage: 'TIMEDEAL', pullUsed: true })]);
    // 21시 강하늘은 조건상 당김 후보지만 연쇄 당김 금지로 제안이 가지 않는다
    expect(findOffers(db, "o.kind = 'PULL' AND o.customer_id = ?", [getCustomerByPhone(db, SEED_PHONES.haneul)!.id])).toHaveLength(0);
    // 남은 15~16시도 당김 없이 타임딜
    expect(findVacancies(db, "status = 'OPEN' AND start_at = ?", [at(15)])).toEqual([expect.objectContaining({ stage: 'TIMEDEAL' })]);
  });
});

describe('시나리오 3·4: 시계 진행 → 재확인 무응답 자동 취소, 노쇼 판정', () => {
  it('13:00 2차 재확인 문자 → 13:30 자동 취소(NO_RECONFIRM) → 공실 처리', () => {
    advanceClock(db, 60 * MIN);
    expect(lastMessage(SEED_PHONES.seoyeon)).toMatchObject({ kind: 'RECONFIRM' });
    advanceClock(db, 30 * MIN);
    const r = resOf(SEED_PHONES.seoyeon).find((x) => x.startAt === at(15) && x.storeId === getStoreBySlug(db, 'practice')!.id)!;
    expect(r).toMatchObject({ status: 'CANCELLED', cancelReason: 'NO_RECONFIRM' });
    expect(findVacancies(db, "reason = 'NO_RECONFIRM' AND status = 'OPEN'")).toEqual([
      expect.objectContaining({ startAt: at(15), endAt: at(16), stage: 'TIMEDEAL' }),
    ]);
  });

  it('체크인 없이 13:15가 지나면 노쇼, 노쇼 횟수 +1, 남은 시간은 타임딜', () => {
    expect(getCustomerByPhone(db, SEED_PHONES.haneul)!.noShowCount).toBe(0);
    advanceClock(db, 75 * MIN);
    expect(getCustomerByPhone(db, SEED_PHONES.haneul)!.noShowCount).toBe(1);
    expect(resOf(SEED_PHONES.haneul).find((r) => r.startAt === at(13))!.status).toBe('NO_SHOW');
    const practice = getStoreBySlug(db, 'practice')!.id;
    expect(findVacancies(db, "store_id = ? AND reason = 'NO_SHOW' AND status = 'OPEN'", [practice])).toEqual([
      expect.objectContaining({ startAt: at(13, 15), endAt: at(14), stage: 'TIMEDEAL' }),
    ]);
    // 식당은 업종 설정상 노쇼 판정이 10분이라 13:10에 이미 판정됐다
    const bistro = getStoreBySlug(db, 'bistro')!.id;
    expect(findVacancies(db, "store_id = ? AND reason = 'NO_SHOW' AND status = 'OPEN'", [bistro])).toEqual([
      expect.objectContaining({ startAt: at(13, 10), endAt: at(14) }),
    ]);
  });
});

describe('시나리오 5: QR 체크인', () => {
  it('만료된 QR(갱신 주기 2회 경과)로는 체크인이 거부된다', () => {
    advanceClock(db, 50 * MIN); // 12:50
    const old = makeQrToken(getStoreBySlug(db, 'practice')!.id, clockNow(db), qrSecret(db));
    advanceClock(db, 60_000);
    expect(() => checkinWithQr(db, { qrToken: old, phone: SEED_PHONES.haneul, code: '123456' })).toThrow(/만료/);
  });
  it('유효한 QR이라도 시작 ±15분 밖이면 거부, 안이면 출석 처리', () => {
    const store = getStoreBySlug(db, 'practice')!.id;
    const fresh = () => makeQrToken(store, clockNow(db), qrSecret(db));
    expect(() => checkinWithQr(db, { qrToken: fresh(), phone: SEED_PHONES.haneul, code: '123456' })).toThrow(/아직 체크인 시간이 아니에요/);
    advanceClock(db, 50 * MIN);
    expect(checkinWithQr(db, { qrToken: fresh(), phone: SEED_PHONES.haneul, code: '123456' }).message).toContain('체크인되었어요');
    expect(resOf(SEED_PHONES.haneul).find((r) => r.startAt === at(13))!.status).toBe('CHECKED_IN');
  });
});

describe('예약 제한', () => {
  it('노쇼 누적 3회 번호는 예약이 거부된다', () => {
    expect(() =>
      bookSlot(db, { storeSlug: 'practice', resourceId: rooms()['A룸'], startAt: at(20), hours: 1, name: '오준호', phone: SEED_PHONES.junho, code: '123456' }),
    ).toThrow(/노쇼가 3회/);
  });
  it('인증번호가 틀리면 거부된다', () => {
    expect(() =>
      bookSlot(db, { storeSlug: 'practice', resourceId: rooms()['A룸'], startAt: at(20), hours: 1, name: '테스트', phone: NEW_PHONE, code: '000000' }),
    ).toThrow(/인증번호/);
  });
  it('식당은 테이블 수용 인원을 넘는 인원을 거부한다', () => {
    const t2 = getResources(db, getStoreBySlug(db, 'bistro')!.id)[0].id;
    expect(() =>
      bookSlot(db, { storeSlug: 'bistro', resourceId: t2, startAt: at(15), hours: 1, partySize: 3, name: '테스트', phone: NEW_PHONE, code: '123456' }),
    ).toThrow(/최대 2명/);
  });
});

describe('동시 수락 경합: 한 명만 성공', () => {
  it('같은 제안을 두 커넥션에서 동시에 수락해도 한 번만 확정된다', () => {
    const A = rooms()['A룸'];
    registerWaitlist(db, { storeSlug: 'practice', name: '테스트', phone: NEW_PHONE, code: '123456', consent: true, hours: 1, rank1: { resourceId: A, startAt: at(14) } });
    cancelByCustomer(db, { phone: SEED_PHONES.minsu, reservationId: resOf(SEED_PHONES.minsu).find((r) => r.startAt === at(14))!.id });
    const token = tokenOf(lastMessage(NEW_PHONE).link);

    const db2 = openDb(db.name);
    const results = [db, db2].map((conn) => {
      try {
        acceptOffer(conn, token);
        return 'ok';
      } catch (e) {
        return e instanceof DomainError ? 'rejected' : 'error';
      }
    });
    db2.close();
    expect(results.sort()).toEqual(['ok', 'rejected']);
    expect(resOf(NEW_PHONE).filter((r) => r.status === 'CONFIRMED')).toHaveLength(1);
  });

  it('두 고객이 두 커넥션에서 같은 빈 칸을 예약하면 한 명만 성공한다(slot_hold UNIQUE)', () => {
    const A = rooms()['A룸'];
    const db2 = openDb(db.name);
    const input = (phone: string) => ({ storeSlug: 'practice', resourceId: A, startAt: at(20), hours: 1, name: '경합', phone, code: '123456' });
    const r1 = (() => { try { bookSlot(db, input('01012340001')); return 'ok'; } catch { return 'rejected'; } })();
    const r2 = (() => { try { bookSlot(db2, input('01012340002')); return 'ok'; } catch (e) { return (e as Error).message; } })();
    db2.close();
    expect(r1).toBe('ok');
    expect(r2).toMatch(/먼저 예약/);
    const holds = db.prepare('SELECT COUNT(*) n FROM slot_hold WHERE resource_id = ? AND slot_start = ?').get(A, at(20)) as { n: number };
    expect(holds.n).toBe(1);
  });
});
