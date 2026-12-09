// 데이터 기반 운영 최적화: 매장 이력에서 패턴을 계산하고 설정 추천을 만든다(순수 함수).
import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, HOUR } from '@/lib/engine';
import {
  buildInsights,
  customerScores,
  lossHeatmap,
  offerLatency,
  pullDiscountStats,
  reconfirmStats,
  recommendOfferMinutes,
  recommendPullDiscount,
  recommendReconfirm,
  timedealStats,
  waitOrderSim,
  type HistOffer,
  type HistReconfirm,
  type History,
} from '@/lib/engine/insights';
import { generateHistory } from '@/lib/service/history';

// 2026-12-07(월) 00:00 KST
const MON = Date.UTC(2026, 11, 6, 15);
const at = (day: number, h: number) => MON + day * 24 * HOUR + h * HOUR;

const offer = (o: Partial<HistOffer>): HistOffer => ({
  kind: 'WAITLIST', customerId: 1, discountPct: 0, outcome: 'ACCEPTED', latencyMin: 3, ...o,
});
const times = <T>(n: number, f: (i: number) => T): T[] => Array.from({ length: n }, (_, i) => f(i));

describe('lossHeatmap', () => {
  it('요일(월=0)×시간(KST)별 취소·노쇼 비율을 센다', () => {
    const cells = lossHeatmap([
      { startAt: at(0, 19), status: 'DONE', customerId: 1 },
      { startAt: at(0, 19), status: 'NO_SHOW', customerId: 2 },
      { startAt: at(0, 19), status: 'CANCELLED', customerId: 3 },
      { startAt: at(0, 19), status: 'DONE', customerId: 4 },
      { startAt: at(4, 20), status: 'NO_SHOW', customerId: 5 },
    ], 10, 24);
    expect(cells).toHaveLength(7 * 14);
    expect(cells.find((c) => c.weekday === 0 && c.hour === 19)).toMatchObject({ total: 4, noShow: 1, cancelled: 1, rate: 0.5 });
    expect(cells.find((c) => c.weekday === 4 && c.hour === 20)).toMatchObject({ total: 1, rate: 1 });
    expect(cells.find((c) => c.weekday === 1 && c.hour === 19)).toMatchObject({ total: 0, rate: 0 });
  });
});

describe('재확인 문자 시점', () => {
  const recs: HistReconfirm[] = [
    ...times(40, (i) => ({ timing: { kind: 'DAY_BEFORE' as const, hour: 19 }, responded: i < 32, customerId: i })), // 80%
    ...times(40, (i) => ({ timing: { kind: 'DAY_BEFORE' as const, hour: 20 }, responded: i < 28, customerId: i })), // 70%
    ...times(5, (i) => ({ timing: { kind: 'DAY_BEFORE' as const, hour: 21 }, responded: true, customerId: i })), // 표본 부족
    ...times(40, (i) => ({ timing: { kind: 'SAME_DAY' as const, hoursBefore: 1 }, responded: i < 38, customerId: i })), // 95% (마감 조건 위반)
    ...times(40, (i) => ({ timing: { kind: 'SAME_DAY' as const, hoursBefore: 2 }, responded: i < 30, customerId: i })), // 75%
    ...times(40, (i) => ({ timing: { kind: 'SAME_DAY' as const, hoursBefore: 3 }, responded: i < 34, customerId: i })), // 85%
  ];

  it('시점별 발송·응답·응답률을 낸다', () => {
    const s = reconfirmStats(recs);
    expect(s.find((x) => x.timing.kind === 'DAY_BEFORE' && x.timing.hour === 19)).toMatchObject({ sent: 40, responded: 32, rate: 0.8 });
  });

  it('표본이 충분한 시점 중 응답률이 가장 높은 시점을 고르되, 자동 취소 마감보다 늦은 문자는 고르지 않는다', () => {
    const r = recommendReconfirm(reconfirmStats(recs), { ...DEFAULT_SETTINGS, reconfirmDayBeforeHour: 20, reconfirmHoursBefore: 2, reconfirmDeadlineMinutes: 90 });
    expect(r.patch).toEqual({ reconfirmDayBeforeHour: 19, reconfirmHoursBefore: 3 });
    expect(r.before).toEqual({ dayBefore: 0.7, sameDay: 0.75 });
    expect(r.after).toEqual({ dayBefore: 0.8, sameDay: 0.85 });
    expect(r.changed).toBe(true);
  });

  it('지금 설정이 이미 최선이면 바꾸지 않는다', () => {
    const r = recommendReconfirm(reconfirmStats(recs), { ...DEFAULT_SETTINGS, reconfirmDayBeforeHour: 19, reconfirmHoursBefore: 3 });
    expect(r.changed).toBe(false);
    expect(r.patch).toBeNull();
  });
});

describe('제안 응답 대기시간', () => {
  const offers = [
    ...times(18, (i) => offer({ latencyMin: 1 + (i % 6) })), // 1~6분
    offer({ latencyMin: 9 }),
    offer({ latencyMin: 13 }),
    offer({ outcome: 'EXPIRED', latencyMin: null }),
    offer({ outcome: 'DECLINED', latencyMin: 2 }),
  ];

  it('수락까지 걸린 시간의 누적 비율과 90% 지점을 낸다', () => {
    const l = offerLatency(offers);
    expect(l.accepted).toBe(20);
    expect(l.total).toBe(22);
    expect(l.p90).toBe(6);
    expect(l.cdf.find((c) => c.minute === 6)?.share).toBe(0.9);
    expect(l.cdf.find((c) => c.minute === 9)?.share).toBe(0.95);
  });

  it('수락의 90%가 끝나는 시간으로 줄이되, 3분 아래·현재 설정 위로는 가지 않는다', () => {
    const r = recommendOfferMinutes(offerLatency(offers), 15);
    expect(r.patch).toEqual({ offerMinutes: 6 });
    expect(r.coverage).toBe(0.9);
    expect(r.fasterBy).toBe(9);
    expect(recommendOfferMinutes(offerLatency(offers), 5).patch).toBeNull();
    expect(recommendOfferMinutes(offerLatency(times(20, () => offer({ latencyMin: 1 }))), 15).patch).toEqual({ offerMinutes: 3 });
  });
});

describe('당김 할인율', () => {
  const pull = (pct: number, n: number, acc: number) =>
    times(n, (i) => offer({ kind: 'PULL', discountPct: pct, outcome: i < acc ? 'ACCEPTED' : 'DECLINED' }));
  const offers = [...pull(0, 20, 4), ...pull(5, 20, 7), ...pull(10, 20, 9), ...pull(15, 20, 9), ...pull(30, 5, 5)];

  it('할인율별 수락률과 제안 1건당 기대 회수액을 낸다', () => {
    const s = pullDiscountStats(offers, 10_000);
    expect(s.find((x) => x.pct === 10)).toMatchObject({ offers: 20, accepted: 9, rate: 0.45, expectedPerOffer: 4050 });
  });

  it('표본 10건 이상 중 기대 회수액이 가장 큰 할인율을 고르고, 같으면 낮은 할인율', () => {
    const r = recommendPullDiscount(pullDiscountStats(offers, 10_000), 5);
    expect(r.patch).toEqual({ pullDiscountPct: 10 });
    expect(r.before).toBe(0.35);
    expect(r.after).toBe(0.45);
  });
});

describe('고객 이력과 대기 제안 순서', () => {
  const h: Pick<History, 'reservations' | 'offers'> = {
    reservations: [
      ...times(8, () => ({ startAt: at(0, 10), status: 'DONE' as const, customerId: 1 })),
      ...times(2, () => ({ startAt: at(0, 10), status: 'NO_SHOW' as const, customerId: 1 })),
      ...times(4, () => ({ startAt: at(0, 10), status: 'DONE' as const, customerId: 2 })),
    ],
    offers: [
      ...times(4, (i) => offer({ customerId: 1, outcome: i < 1 ? 'ACCEPTED' : 'EXPIRED', latencyMin: i < 1 ? 2 : null })),
      ...times(4, () => offer({ customerId: 2, outcome: 'ACCEPTED' })),
    ],
  };

  it('방문·노쇼·제안 수락을 묶어 고객별 이행률·응답률(라플라스 보정)과 점수를 낸다', () => {
    const s = customerScores(h);
    const c1 = s.find((x) => x.customerId === 1)!;
    const c2 = s.find((x) => x.customerId === 2)!;
    expect(c1).toMatchObject({ visits: 8, noShows: 2, offers: 4, accepted: 1 });
    expect(c1.fulfillRate).toBeCloseTo(9 / 12);
    expect(c1.acceptRate).toBeCloseTo(2 / 6);
    expect(c2.acceptRate).toBeCloseTo(5 / 6);
    expect(c2.score).toBeGreaterThan(c1.score);
    expect(s[0].customerId).toBe(2);
  });

  it('등록순 대신 점수순으로 제안하면 첫 제안 수락 기대치가 오른다', () => {
    const sim = waitOrderSim([{ candidates: [1, 2], filled: true }, { candidates: [2, 1], filled: true }, { candidates: [1], filled: false }], customerScores(h));
    expect(sim.vacancies).toBe(2);
    expect(sim.byRegistration).toBeCloseTo((2 / 6 + 5 / 6) / 2);
    expect(sim.byScore).toBeCloseTo(5 / 6);
  });
});

describe('타임딜 할인 전략', () => {
  it('시간대별로 판매율×(1-할인)이 가장 큰 할인율을 고른다', () => {
    const td = (band: 'WEEKDAY_DAY' | 'WEEKEND', pct: number, n: number, sold: number) =>
      times(n, (i) => ({ band, discountPct: pct, sold: i < sold }));
    const s = timedealStats([...td('WEEKDAY_DAY', 0, 10, 2), ...td('WEEKDAY_DAY', 20, 10, 7), ...td('WEEKEND', 0, 10, 8), ...td('WEEKEND', 20, 10, 9)]);
    expect(s.find((b) => b.band === 'WEEKDAY_DAY')?.best).toBe(20);
    expect(s.find((b) => b.band === 'WEEKEND')?.best).toBe(0);
  });
});

describe('가상 24주 이력 + 전체 인사이트', () => {
  const settings = { ...DEFAULT_SETTINGS };
  const hist = generateHistory({ seed: 7, weeks: 24, resources: 3, openHour: 10, closeHour: 24, end: MON });
  const ins = buildInsights(hist, settings, 15_000);

  it('같은 시드면 같은 이력을 만든다(결정적)', () => {
    const again = generateHistory({ seed: 7, weeks: 24, resources: 3, openHour: 10, closeHour: 24, end: MON });
    expect(again.reservations.length).toBe(hist.reservations.length);
    expect(again.offers.slice(0, 20)).toEqual(hist.offers.slice(0, 20));
    expect(hist.reservations.every((r) => r.startAt < MON && r.startAt >= MON - 24 * 7 * 24 * HOUR)).toBe(true);
  });

  it('KPI와 히트맵이 채워진다', () => {
    expect(ins.kpis.reservations).toBeGreaterThan(1000);
    expect(ins.kpis.noShowRate).toBeGreaterThan(0);
    expect(ins.kpis.fillRate).toBeGreaterThan(0);
    expect(ins.heatmap).toHaveLength(7 * 14);
    // 금·토 저녁이 손실이 큰 시간대로 잡힌다
    expect(ins.hotspots.slice(0, 3).every((c) => (c.weekday === 4 || c.weekday === 5) && c.hour >= 19)).toBe(true);
  });

  it('설정 추천: 재확인 시점, 응답 대기시간, 당김 할인율 / 전략 제안: 대기 순서, 타임딜', () => {
    expect(ins.recommendations.map((r) => r.id)).toEqual(['reconfirm', 'offerWindow', 'waitOrder', 'pullDiscount', 'timedeal']);
    const rec = Object.fromEntries(ins.recommendations.map((r) => [r.id, r]));
    expect(rec.reconfirm.patch).toEqual({ reconfirmDayBeforeHour: 19, reconfirmHoursBefore: 3 });
    expect(rec.offerWindow.patch?.offerMinutes).toBeLessThan(15);
    expect(rec.offerWindow.patch?.offerMinutes).toBeGreaterThanOrEqual(3);
    expect(rec.pullDiscount.patch).toEqual({ pullDiscountPct: 10 });
    expect(ins.waitOrder.byScore).toBeGreaterThan(ins.waitOrder.byRegistration);
    // 설정에 없는 항목은 적용 버튼 없이 전략 제안으로만
    expect(rec.waitOrder.patch).toBeNull();
    expect(rec.timedeal.patch).toBeNull();
    expect(ins.timedeal.map((b) => b.band)).toEqual(['WEEKDAY_DAY', 'WEEKDAY_EVENING', 'WEEKEND']);
  });

  it('고객 이력 상위와 주의 고객을 낸다', () => {
    expect(ins.customers.top).toHaveLength(5);
    expect(ins.customers.top[0].score).toBeGreaterThanOrEqual(ins.customers.top[4].score);
    expect(ins.customers.watch.length).toBeGreaterThan(0);
    expect(ins.customers.watch.every((c) => c.noShows >= 2)).toBe(true);
    expect(ins.customers.top.every((c) => c.name.length > 0)).toBe(true);
  });
});
