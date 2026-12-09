import { describe, expect, it } from 'vitest';
import { ADDONS, MARKET_REF, PLANS, breakEven, savingsVsMarket } from '@/lib/plans';

describe('요금제', () => {
  it('제안서 플랜 비교표 그대로: Basic 59,000 / Standard 89,000 / Premium 109,000, 태블릿 0·1·2대', () => {
    const fixed = PLANS.filter((p) => p.monthly !== null);
    expect(fixed.map((p) => [p.key, p.monthly, p.tablets])).toEqual([
      ['basic', 59_000, 0],
      ['standard', 89_000, 1],
      ['premium', 109_000, 2],
    ]);
    expect(PLANS.at(-1)).toMatchObject({ key: 'custom', monthly: null });
  });

  it('손익분기: 회수 1건 50,000원 가정이면 1.2 / 1.8 / 2.2건, 월 2~3건이면 본전', () => {
    expect(PLANS.filter((p) => p.monthly).map((p) => breakEven(p.monthly!, 50_000))).toEqual([1.2, 1.8, 2.2]);
  });

  it('손익분기: 매장 단가가 낮으면 필요한 회수 건수가 늘어난다(연습실 1시간 15,000원 → Basic 3.9건)', () => {
    expect(breakEven(59_000, 15_000)).toBe(3.9);
    expect(breakEven(59_000, 0)).toBe(Infinity);
  });

  it('비교 기준 99,000원 대비 절감률: Basic 40%, Standard 10%, Premium은 10% 더 비싸다(음수)', () => {
    expect(MARKET_REF.monthly).toBe(99_000);
    expect(savingsVsMarket(59_000)).toBe(40.4);
    expect(savingsVsMarket(89_000)).toBe(10.1);
    expect(savingsVsMarket(109_000)).toBe(-10.1);
  });

  it('부가 상품: 추가 태블릿·추가 지점·문자 초과·프리미엄 통계', () => {
    expect(ADDONS.map((a) => a.key)).toEqual(['tablet', 'branch', 'sms', 'stats']);
    expect(ADDONS.find((a) => a.key === 'stats')!.price).toBe('월 19,000원');
  });
});
