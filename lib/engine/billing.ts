// 칸칸 과금 규칙(순수 함수). 사장님·손님 어느 쪽도 악용하거나 손해 보지 않도록 다음을 지킨다.
// 1) 순증만: 예약을 옮긴 것(2순위 이동·당김)은 예약 수가 늘지 않으므로 0원 → 연쇄 이동에 수수료가 겹치지 않는다
// 2) 이용 완료만: 노쇼·취소된 채움은 0원 → 칸칸이 노쇼·취소로 돈을 벌 이유가 없다
// 3) 사장님이 직접 받은 예약은 0원 → 칸칸이 데려온 손님(대기·타임딜)에만
// 4) 회복 매출의 10% 이하, 건당 최대 1,000원 → 할인 판매·짧은 칸에서 수수료가 과해지지 않는다
// 5) 매장별 월 상한(자원 수 비례) → 잘 될수록 건당 부담이 줄고, 큰 매장이 작은 매장보다 싸지지 않는다
import { HOUR, type Ms, type ReservationSource, type ReservationStatus } from './types';

export const PRICING = {
  /** 건당 최대 수수료(원) */
  perFill: 1000,
  /** 회복 매출 대비 최대 비율 */
  maxRate: 0.1,
  /** 월 상한(원): 자원 capResources개까지 */
  capBase: 19_900,
  capResources: 5,
  /** 자원 1개 추가마다 상한 증가분(원) */
  capPerExtraResource: 3_000,
} as const;

/** 과금 판단에 필요한 예약 필드만 */
export interface BillingReservation {
  id: number;
  source: ReservationSource;
  status: ReservationStatus;
  /** 예약을 옮겨 온 경우 원래 시작 시각(2순위 이동·당김). 새 예약이면 null */
  movedFromStart: number | null;
  discountPct: number;
  startAt: Ms;
  endAt: Ms;
}

export type ChargeState = 'CHARGED' | 'PENDING' | 'EXCLUDED';
export type ExcludeReason = 'DIRECT' | 'MOVE' | 'NOT_USED';
export interface Charge {
  state: ChargeState;
  fee: number;
  reason: ExcludeReason | null;
}

/** 칸칸이 데려온 손님으로 생긴 예약 출처 */
const KANKAN_SOURCES: readonly ReservationSource[] = ['WAITLIST', 'TIMEDEAL', 'PULL'];
const NOT_USED: readonly ReservationStatus[] = ['NO_SHOW', 'CANCELLED', 'MOVED'];

/** 수수료 = min(건당 상한, 회복 매출 × 10%), 10원 단위 내림 */
export function feeFor(hourlyPrice: number, durationMs: Ms, discountPct: number): number {
  const revenue = hourlyPrice * (durationMs / HOUR) * (1 - discountPct / 100);
  const byRate = Math.floor((revenue * PRICING.maxRate) / 10) * 10;
  return Math.max(0, Math.min(PRICING.perFill, byRate));
}

export function chargeFor(r: BillingReservation, hourlyPrice: number, now: Ms): Charge {
  if (!KANKAN_SOURCES.includes(r.source)) return { state: 'EXCLUDED', fee: 0, reason: 'DIRECT' };
  if (r.movedFromStart !== null) return { state: 'EXCLUDED', fee: 0, reason: 'MOVE' };
  if (NOT_USED.includes(r.status)) return { state: 'EXCLUDED', fee: 0, reason: 'NOT_USED' };
  const fee = feeFor(hourlyPrice, r.endAt - r.startAt, r.discountPct);
  // 체크인했거나, 노쇼 판정이 취소됐거나, 이용 시간이 끝났는데 노쇼 판정이 없으면 이용 완료
  const used = r.status === 'CHECKED_IN' || r.status === 'NOSHOW_REVOKED' || (r.status === 'CONFIRMED' && r.endAt <= now);
  return { state: used ? 'CHARGED' : 'PENDING', fee, reason: null };
}

export interface Recovered {
  /** 새 손님으로 채우고 이용까지 끝난 예약 수 */
  count: number;
  /** 그 예약들의 매출(할인 반영) */
  revenue: number;
  /** 당김(앞당긴 예약)에 준 할인 금액 */
  discountCost: number;
  /** 되찾은 매출 = revenue − discountCost */
  net: number;
  pendingCount: number;
  pendingRevenue: number;
}

const revenueOf = (r: BillingReservation, hourlyPrice: number) =>
  Math.round(hourlyPrice * ((r.endAt - r.startAt) / HOUR) * (1 - r.discountPct / 100));

/**
 * 칸칸이 되찾은 매출: 요금(chargeFor)과 같은 기준(순증·이용 완료)으로 센 예약의 매출에서
 * 당김으로 옮긴 예약의 할인 금액을 뺀다. 요금제 손익분기 계산에 쓴다.
 */
export function recovered(items: BillingReservation[], hourlyPrice: number, now: Ms): Recovered {
  let count = 0, revenue = 0, discountCost = 0, pendingCount = 0, pendingRevenue = 0;
  for (const r of items) {
    const c = chargeFor(r, hourlyPrice, now);
    if (c.state === 'CHARGED') {
      count++;
      revenue += revenueOf(r, hourlyPrice);
    } else if (c.state === 'PENDING') {
      pendingCount++;
      pendingRevenue += revenueOf(r, hourlyPrice);
    } else if (r.source === 'PULL' && r.discountPct > 0 && !NOT_USED.includes(r.status)) {
      discountCost += Math.round(hourlyPrice * ((r.endAt - r.startAt) / HOUR) * (r.discountPct / 100));
    }
  }
  return { count, revenue, discountCost, net: revenue - discountCost, pendingCount, pendingRevenue };
}

export const monthlyCap = (resourceCount: number): number =>
  PRICING.capBase + Math.max(0, resourceCount - PRICING.capResources) * PRICING.capPerExtraResource;

export interface MonthlyBill {
  chargedCount: number;
  subtotal: number;
  cap: number;
  total: number;
  /** 상한으로 면제된 금액 */
  waived: number;
  pendingCount: number;
  pendingFee: number;
  excluded: Partial<Record<ExcludeReason, number>>;
}

export function monthlyBill(items: BillingReservation[], hourlyPrice: number, resourceCount: number, now: Ms): MonthlyBill {
  let chargedCount = 0, subtotal = 0, pendingCount = 0, pendingFee = 0;
  const excluded: Partial<Record<ExcludeReason, number>> = {};
  for (const r of items) {
    const c = chargeFor(r, hourlyPrice, now);
    if (c.state === 'CHARGED') { chargedCount++; subtotal += c.fee; }
    else if (c.state === 'PENDING') { pendingCount++; pendingFee += c.fee; }
    else if (c.reason !== 'DIRECT') excluded[c.reason!] = (excluded[c.reason!] ?? 0) + 1;
  }
  const cap = monthlyCap(resourceCount);
  const total = Math.min(subtotal, cap);
  return { chargedCount, subtotal, cap, total, waived: subtotal - total, pendingCount, pendingFee, excluded };
}
