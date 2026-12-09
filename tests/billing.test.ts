// 칸칸 과금 규칙: "순증 + 이용 완료" 예약에만, 회복 매출의 10% 이하, 매장별 월 상한
import { describe, expect, it } from 'vitest';
import { HOUR } from '@/lib/engine/types';
import { chargeFor, feeFor, monthlyBill, monthlyCap, PRICING, recovered, type BillingReservation } from '@/lib/engine/billing';

const NOW = Date.UTC(2026, 11, 9, 12);
const past = NOW - 5 * HOUR;
const future = NOW + 5 * HOUR;
const r = (o: Partial<BillingReservation>): BillingReservation => ({
  id: 1, source: 'WAITLIST', status: 'CHECKED_IN', movedFromStart: null, discountPct: 0,
  startAt: past, endAt: past + HOUR, ...o,
});

describe('chargeFor: 어떤 예약에 요금을 매기나', () => {
  it('대기 손님이 새로 들어와 이용을 마치면 청구한다', () => {
    expect(chargeFor(r({}), 15_000, NOW)).toMatchObject({ state: 'CHARGED', fee: 1000 });
  });

  it('예약을 옮긴 것(2순위 이동)은 예약 수가 늘지 않아 청구하지 않는다', () => {
    expect(chargeFor(r({ movedFromStart: past - HOUR }), 15_000, NOW)).toMatchObject({ state: 'EXCLUDED', fee: 0, reason: 'MOVE' });
  });

  it('당김(앞당긴 예약)도 순증이 아니라 청구하지 않는다', () => {
    expect(chargeFor(r({ source: 'PULL', movedFromStart: past + 2 * HOUR }), 15_000, NOW).reason).toBe('MOVE');
  });

  it('사장님이 직접 받은 예약은 다시 열린 칸을 채워도 0원이다', () => {
    expect(chargeFor(r({ source: 'DIRECT' }), 15_000, NOW)).toMatchObject({ state: 'EXCLUDED', reason: 'DIRECT' });
  });

  it('노쇼·취소된 채움은 청구하지 않는다 (사장님이 위약금과 수수료를 이중으로 떠안지 않게)', () => {
    expect(chargeFor(r({ status: 'NO_SHOW' }), 15_000, NOW).reason).toBe('NOT_USED');
    expect(chargeFor(r({ status: 'CANCELLED' }), 15_000, NOW).reason).toBe('NOT_USED');
  });

  it('노쇼 판정이 취소되면(손님이 실제로 왔음) 청구한다', () => {
    expect(chargeFor(r({ status: 'NOSHOW_REVOKED' }), 15_000, NOW).state).toBe('CHARGED');
  });

  it('아직 이용 전이면 청구 예정으로만 둔다', () => {
    expect(chargeFor(r({ status: 'CONFIRMED', startAt: future, endAt: future + HOUR }), 15_000, NOW)).toMatchObject({ state: 'PENDING', fee: 1000 });
  });

  it('이용 시간이 지났고 노쇼 판정이 없으면 이용한 것으로 본다', () => {
    expect(chargeFor(r({ status: 'CONFIRMED' }), 15_000, NOW).state).toBe('CHARGED');
  });

  it('타임딜 판매도 청구 대상이다', () => {
    expect(chargeFor(r({ source: 'TIMEDEAL', discountPct: 30 }), 15_000, NOW).state).toBe('CHARGED');
  });
});

describe('feeFor: 수수료는 회복 매출의 10%를 넘지 않는다', () => {
  it('정가 1.5만원 1시간이면 1,000원', () => {
    expect(feeFor(15_000, HOUR, 0)).toBe(1000);
  });
  it('반값 타임딜 7,500원이면 750원', () => {
    expect(feeFor(15_000, HOUR, 50)).toBe(750);
  });
  it('30분짜리 짧은 칸이면 그만큼 줄어든다(10원 단위 내림)', () => {
    expect(feeFor(15_000, HOUR / 2, 0)).toBe(750);
  });
  it('2시간 채움이어도 건당 1,000원을 넘지 않는다', () => {
    expect(feeFor(15_000, 2 * HOUR, 0)).toBe(PRICING.perFill);
  });
});

describe('monthlyCap / monthlyBill: 매장별 월 상한', () => {
  it('자원 5개까지는 19,900원, 하나 늘 때마다 3,000원', () => {
    expect(monthlyCap(3)).toBe(19_900);
    expect(monthlyCap(5)).toBe(19_900);
    expect(monthlyCap(8)).toBe(28_900);
  });

  it('청구액 합계가 상한을 넘으면 상한까지만 받는다', () => {
    const items = Array.from({ length: 30 }, (_, i) => r({ id: i + 1 }));
    const bill = monthlyBill(items, 15_000, 3, NOW);
    expect(bill.chargedCount).toBe(30);
    expect(bill.subtotal).toBe(30_000);
    expect(bill.total).toBe(19_900);
    expect(bill.waived).toBe(10_100);
  });

  it('연쇄 이동(취소 1건 → 이동 1건 + 새 손님 1건)은 1건만 청구한다', () => {
    const bill = monthlyBill([r({ id: 1, movedFromStart: past }), r({ id: 2 })], 15_000, 3, NOW);
    expect(bill.chargedCount).toBe(1);
    expect(bill.total).toBe(1000);
    expect(bill.excluded).toEqual({ MOVE: 1 });
  });

  it('청구 예정 금액은 합계에 넣지 않고 따로 보여 준다', () => {
    const bill = monthlyBill([r({ id: 1, status: 'CONFIRMED', startAt: future, endAt: future + HOUR })], 15_000, 3, NOW);
    expect(bill.total).toBe(0);
    expect(bill.pendingCount).toBe(1);
    expect(bill.pendingFee).toBe(1000);
  });
});

describe('recovered: 칸칸이 되찾은 매출', () => {
  it('새 손님으로 채우고 이용을 마친 예약의 매출을 더하고, 당김 할인으로 깎인 금액은 뺀다', () => {
    const items = [
      r({ id: 1, source: 'WAITLIST' }), // 15,000
      r({ id: 2, source: 'TIMEDEAL', discountPct: 20 }), // 12,000
      r({ id: 3, source: 'TIMEDEAL', startAt: past, endAt: past + 40 * 60_000 }), // 10,000
      r({ id: 4, source: 'PULL', movedFromStart: past + 3 * HOUR, discountPct: 10 }), // 할인 비용 1,500
      r({ id: 5, source: 'WAITLIST', movedFromStart: past - HOUR }), // 옮기기: 0
      r({ id: 6, source: 'DIRECT' }), // 직접 예약: 0
      r({ id: 7, source: 'TIMEDEAL', status: 'NO_SHOW' }), // 이용 안 함: 0
      r({ id: 8, source: 'WAITLIST', status: 'CONFIRMED', startAt: future, endAt: future + HOUR }), // 이용 전
    ];
    expect(recovered(items, 15_000, NOW)).toEqual({ count: 3, revenue: 37_000, discountCost: 1_500, net: 35_500, pendingCount: 1, pendingRevenue: 15_000 });
  });
});
