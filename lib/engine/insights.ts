// 데이터 기반 운영 최적화(순수 함수): 매장의 누적 이력에서 패턴을 계산하고 설정값을 추천한다.
// 학습 모델이 아니라 "표본이 충분한 구간끼리 비교해 더 나은 값을 고르는" 통계 규칙이다. 이력이 쌓일수록 매주 다시 계산한다.
// 입력은 DB와 무관한 기록 배열이고, 출력은 숫자와 설정 패치(Partial<Settings>)다.
import { kstDayStart, kstHour } from './time';
import type { Ms, Settings } from './types';

// ───────────── 입력 기록 ─────────────

export interface HistReservation {
  startAt: Ms;
  status: 'DONE' | 'CANCELLED' | 'NO_SHOW';
  customerId: number;
}
export type ReconfirmTiming = { kind: 'DAY_BEFORE'; hour: number } | { kind: 'SAME_DAY'; hoursBefore: number };
export interface HistReconfirm {
  timing: ReconfirmTiming;
  responded: boolean;
  customerId: number;
}
export interface HistOffer {
  kind: 'WAITLIST' | 'PULL';
  customerId: number;
  discountPct: number;
  outcome: 'ACCEPTED' | 'DECLINED' | 'EXPIRED';
  /** 문자 발송 → 응답까지 분. 무응답(만료)이면 null */
  latencyMin: number | null;
}
export interface HistVacancy {
  /** 그 칸을 기다리던 손님(등록 순서) */
  candidates: number[];
  filled: boolean;
}
export type TimeBand = 'WEEKDAY_DAY' | 'WEEKDAY_EVENING' | 'WEEKEND';
export interface HistTimedeal {
  band: TimeBand;
  discountPct: number;
  sold: boolean;
}
export interface HistCustomer {
  id: number;
  name: string;
  phoneTail: string;
}
export interface History {
  from: Ms;
  to: Ms;
  customers: HistCustomer[];
  reservations: HistReservation[];
  reconfirms: HistReconfirm[];
  offers: HistOffer[];
  vacancies: HistVacancy[];
  timedeals: HistTimedeal[];
}

/** 비교에 쓰는 최소 표본 수 */
export const MIN_SAMPLE = 20;
const MIN_SAMPLE_SMALL = 10;

const ratio = (a: number, b: number) => (b > 0 ? a / b : 0);
/** 월=0 … 일=6 (KST) */
export const kstWeekday = (t: Ms) => (new Date(kstDayStart(t) + 9 * 3_600_000).getUTCDay() + 6) % 7;

// ───────────── 1) 요일×시간 손실 패턴 ─────────────

export interface HeatCell {
  weekday: number;
  hour: number;
  total: number;
  cancelled: number;
  noShow: number;
  /** (취소+노쇼) / 전체 */
  rate: number;
}

export function lossHeatmap(res: HistReservation[], openHour = 10, closeHour = 24): HeatCell[] {
  const cells: HeatCell[] = [];
  for (let weekday = 0; weekday < 7; weekday++)
    for (let hour = openHour; hour < closeHour; hour++) cells.push({ weekday, hour, total: 0, cancelled: 0, noShow: 0, rate: 0 });
  const idx = (w: number, h: number) => w * (closeHour - openHour) + (h - openHour);
  for (const r of res) {
    const h = kstHour(r.startAt);
    if (h < openHour || h >= closeHour) continue;
    const c = cells[idx(kstWeekday(r.startAt), h)];
    c.total++;
    if (r.status === 'CANCELLED') c.cancelled++;
    if (r.status === 'NO_SHOW') c.noShow++;
  }
  for (const c of cells) c.rate = ratio(c.cancelled + c.noShow, c.total);
  return cells;
}

/** 표본이 충분한 칸 중 손실률이 높은 순 */
export const hotspots = (cells: HeatCell[], minTotal = 15, k = 5): HeatCell[] =>
  cells.filter((c) => c.total >= minTotal).sort((a, b) => b.rate - a.rate || a.weekday - b.weekday || a.hour - b.hour).slice(0, k);

// ───────────── 2) 재확인 문자 시점 ─────────────

export interface ReconfirmStat {
  timing: ReconfirmTiming;
  sent: number;
  responded: number;
  rate: number;
}
const timingKey = (t: ReconfirmTiming) => (t.kind === 'DAY_BEFORE' ? `D${t.hour}` : `S${t.hoursBefore}`);

export function reconfirmStats(recs: HistReconfirm[]): ReconfirmStat[] {
  const m = new Map<string, ReconfirmStat>();
  for (const r of recs) {
    const k = timingKey(r.timing);
    const s = m.get(k) ?? { timing: r.timing, sent: 0, responded: 0, rate: 0 };
    s.sent++;
    if (r.responded) s.responded++;
    m.set(k, s);
  }
  const out = [...m.values()].map((s) => ({ ...s, rate: ratio(s.responded, s.sent) }));
  const order = (t: ReconfirmTiming) => (t.kind === 'DAY_BEFORE' ? t.hour : 100 - t.hoursBefore);
  return out.sort((a, b) => order(a.timing) - order(b.timing));
}

export interface ReconfirmRec {
  changed: boolean;
  patch: Pick<Settings, 'reconfirmDayBeforeHour' | 'reconfirmHoursBefore'> | null;
  before: { dayBefore: number | null; sameDay: number | null };
  after: { dayBefore: number | null; sameDay: number | null };
  suggested: { dayBeforeHour: number; hoursBefore: number };
}

/** 응답률이 가장 높은 시점(표본 20건 이상). 당일 문자는 무응답 자동 취소 마감보다 앞서야 한다. 동률이면 지금 설정 유지. */
export function recommendReconfirm(stats: ReconfirmStat[], s: Settings): ReconfirmRec {
  const rateOf = (pred: (t: ReconfirmTiming) => boolean) => stats.find((x) => pred(x.timing))?.rate ?? null;
  const best = <T extends ReconfirmTiming['kind']>(kind: T, valid: (x: ReconfirmStat) => boolean, isCurrent: (x: ReconfirmStat) => boolean) =>
    stats
      .filter((x) => x.timing.kind === kind && x.sent >= MIN_SAMPLE && valid(x))
      .sort((a, b) => b.rate - a.rate || Number(isCurrent(b)) - Number(isCurrent(a)))[0];
  const d = best('DAY_BEFORE', () => true, (x) => x.timing.kind === 'DAY_BEFORE' && x.timing.hour === s.reconfirmDayBeforeHour);
  const sd = best(
    'SAME_DAY',
    (x) => x.timing.kind === 'SAME_DAY' && x.timing.hoursBefore * 60 > s.reconfirmDeadlineMinutes,
    (x) => x.timing.kind === 'SAME_DAY' && x.timing.hoursBefore === s.reconfirmHoursBefore,
  );
  const dayBeforeHour = d && d.timing.kind === 'DAY_BEFORE' ? d.timing.hour : s.reconfirmDayBeforeHour;
  const hoursBefore = sd && sd.timing.kind === 'SAME_DAY' ? sd.timing.hoursBefore : s.reconfirmHoursBefore;
  const changed = dayBeforeHour !== s.reconfirmDayBeforeHour || hoursBefore !== s.reconfirmHoursBefore;
  return {
    changed,
    patch: changed ? { reconfirmDayBeforeHour: dayBeforeHour, reconfirmHoursBefore: hoursBefore } : null,
    before: {
      dayBefore: rateOf((t) => t.kind === 'DAY_BEFORE' && t.hour === s.reconfirmDayBeforeHour),
      sameDay: rateOf((t) => t.kind === 'SAME_DAY' && t.hoursBefore === s.reconfirmHoursBefore),
    },
    after: {
      dayBefore: rateOf((t) => t.kind === 'DAY_BEFORE' && t.hour === dayBeforeHour),
      sameDay: rateOf((t) => t.kind === 'SAME_DAY' && t.hoursBefore === hoursBefore),
    },
    suggested: { dayBeforeHour, hoursBefore },
  };
}

// ───────────── 3) 제안 응답 대기시간 ─────────────

export interface LatencyStats {
  total: number;
  accepted: number;
  /** 수락의 90%가 끝난 시점(분, 최근접 순위) */
  p90: number;
  median: number;
  /** minute분 안에 끝난 수락의 누적 비율(1분~최댓값) */
  cdf: { minute: number; share: number }[];
}

const nearestRank = (sorted: number[], p: number) => (sorted.length ? sorted[Math.max(0, Math.ceil(p * sorted.length) - 1)] : 0);

export function offerLatency(offers: HistOffer[]): LatencyStats {
  const lat = offers
    .filter((o) => o.outcome === 'ACCEPTED' && o.latencyMin !== null)
    .map((o) => o.latencyMin as number)
    .sort((a, b) => a - b);
  const max = lat.at(-1) ?? 0;
  const cdf = Array.from({ length: max }, (_, i) => ({ minute: i + 1, share: ratio(lat.filter((x) => x <= i + 1).length, lat.length) }));
  return { total: offers.length, accepted: lat.length, p90: nearestRank(lat, 0.9), median: nearestRank(lat, 0.5), cdf };
}

export interface OfferWindowRec {
  changed: boolean;
  patch: Pick<Settings, 'offerMinutes'> | null;
  suggested: number;
  /** 추천 시간 안에 끝났던 수락 비율 */
  coverage: number;
  /** 무응답일 때 다음 손님 안내가 빨라지는 시간(분) */
  fasterBy: number;
}

export function recommendOfferMinutes(l: LatencyStats, current: number): OfferWindowRec {
  const suggested = l.accepted >= MIN_SAMPLE ? Math.min(current, Math.max(3, l.p90)) : current;
  const coverage = l.cdf.find((c) => c.minute === suggested)?.share ?? (suggested >= (l.cdf.at(-1)?.minute ?? 0) ? 1 : 0);
  const changed = suggested !== current;
  return { changed, patch: changed ? { offerMinutes: suggested } : null, suggested, coverage, fasterBy: current - suggested };
}

// ───────────── 4) 당김 할인율 ─────────────

export interface PullStat {
  pct: number;
  offers: number;
  accepted: number;
  rate: number;
  /** 제안 1건당 기대 회수액 = 수락률 × 시간당 단가 × (1 − 할인) */
  expectedPerOffer: number;
}

export function pullDiscountStats(offers: HistOffer[], hourlyPrice: number): PullStat[] {
  const m = new Map<number, PullStat>();
  for (const o of offers) {
    if (o.kind !== 'PULL') continue;
    const s = m.get(o.discountPct) ?? { pct: o.discountPct, offers: 0, accepted: 0, rate: 0, expectedPerOffer: 0 };
    s.offers++;
    if (o.outcome === 'ACCEPTED') s.accepted++;
    m.set(o.discountPct, s);
  }
  return [...m.values()]
    .map((s) => {
      const rate = ratio(s.accepted, s.offers);
      return { ...s, rate, expectedPerOffer: Math.round(rate * hourlyPrice * (1 - s.pct / 100)) };
    })
    .sort((a, b) => a.pct - b.pct);
}

export interface PullRec {
  changed: boolean;
  patch: Pick<Settings, 'pullDiscountPct'> | null;
  suggested: number;
  before: number | null;
  after: number | null;
}

export function recommendPullDiscount(stats: PullStat[], current: number): PullRec {
  const ok = stats.filter((s) => s.offers >= MIN_SAMPLE_SMALL);
  const best = [...ok].sort((a, b) => b.expectedPerOffer - a.expectedPerOffer || a.pct - b.pct)[0];
  const suggested = best?.pct ?? current;
  const changed = suggested !== current;
  return {
    changed,
    patch: changed ? { pullDiscountPct: suggested } : null,
    suggested,
    before: stats.find((s) => s.pct === current)?.rate ?? null,
    after: stats.find((s) => s.pct === suggested)?.rate ?? null,
  };
}

// ───────────── 5) 고객 이력 → 대기 제안 순서 ─────────────

export interface CustomerScore {
  customerId: number;
  visits: number;
  noShows: number;
  cancels: number;
  offers: number;
  accepted: number;
  /** 이행률 (방문+1)/(방문+노쇼+2) */
  fulfillRate: number;
  /** 제안 응답률 (수락+1)/(제안+2) */
  acceptRate: number;
  /** 0~1. 이행률과 응답률의 평균 */
  score: number;
}

const PRIOR: Omit<CustomerScore, 'customerId'> = { visits: 0, noShows: 0, cancels: 0, offers: 0, accepted: 0, fulfillRate: 0.5, acceptRate: 0.5, score: 0.5 };

export function customerScores(h: Pick<History, 'reservations' | 'offers'>): CustomerScore[] {
  const m = new Map<number, CustomerScore>();
  const get = (id: number) => {
    let c = m.get(id);
    if (!c) m.set(id, (c = { customerId: id, ...PRIOR }));
    return c;
  };
  for (const r of h.reservations) {
    const c = get(r.customerId);
    if (r.status === 'DONE') c.visits++;
    else if (r.status === 'NO_SHOW') c.noShows++;
    else c.cancels++;
  }
  for (const o of h.offers) {
    const c = get(o.customerId);
    c.offers++;
    if (o.outcome === 'ACCEPTED') c.accepted++;
  }
  for (const c of m.values()) {
    c.fulfillRate = (c.visits + 1) / (c.visits + c.noShows + 2);
    c.acceptRate = (c.accepted + 1) / (c.offers + 2);
    c.score = (c.fulfillRate + c.acceptRate) / 2;
  }
  return [...m.values()].sort((a, b) => b.score - a.score || a.customerId - b.customerId);
}

export interface WaitOrderSim {
  /** 대기자 2명 이상이던 공실 수 */
  vacancies: number;
  /** 첫 제안 수락 기대치: 등록순 */
  byRegistration: number;
  /** 첫 제안 수락 기대치: 고객 점수순 */
  byScore: number;
}

export function waitOrderSim(vacancies: HistVacancy[], scores: CustomerScore[]): WaitOrderSim {
  const by = new Map(scores.map((s) => [s.customerId, s]));
  const of = (id: number) => by.get(id) ?? { customerId: id, ...PRIOR };
  const multi = vacancies.filter((v) => v.candidates.length >= 2);
  let reg = 0, best = 0;
  for (const v of multi) {
    reg += of(v.candidates[0]).acceptRate;
    best += v.candidates.map(of).sort((a, b) => b.score - a.score)[0].acceptRate;
  }
  return { vacancies: multi.length, byRegistration: ratio(reg, multi.length), byScore: ratio(best, multi.length) };
}

// ───────────── 6) 타임딜 할인 전략 ─────────────

export const TIME_BANDS: TimeBand[] = ['WEEKDAY_DAY', 'WEEKDAY_EVENING', 'WEEKEND'];
export const timeBandOf = (t: Ms): TimeBand => (kstWeekday(t) >= 5 ? 'WEEKEND' : kstHour(t) >= 18 ? 'WEEKDAY_EVENING' : 'WEEKDAY_DAY');

export interface TimedealBand {
  band: TimeBand;
  rows: { pct: number; n: number; sold: number; rate: number; expected: number }[];
  /** 판매율 × (1 − 할인)이 가장 큰 할인율(표본 10건 이상). 동률이면 낮은 할인 */
  best: number | null;
}

export function timedealStats(tds: HistTimedeal[]): TimedealBand[] {
  return TIME_BANDS.map((band) => {
    const m = new Map<number, { pct: number; n: number; sold: number }>();
    for (const t of tds) {
      if (t.band !== band) continue;
      const r = m.get(t.discountPct) ?? { pct: t.discountPct, n: 0, sold: 0 };
      r.n++;
      if (t.sold) r.sold++;
      m.set(t.discountPct, r);
    }
    const rows = [...m.values()]
      .map((r) => ({ ...r, rate: ratio(r.sold, r.n), expected: ratio(r.sold, r.n) * (1 - r.pct / 100) }))
      .sort((a, b) => a.pct - b.pct);
    const best = rows.filter((r) => r.n >= MIN_SAMPLE_SMALL).sort((a, b) => b.expected - a.expected || a.pct - b.pct)[0];
    return { band, rows, best: best?.pct ?? null };
  });
}

// ───────────── 종합 ─────────────

export type RecommendationId = 'reconfirm' | 'offerWindow' | 'waitOrder' | 'pullDiscount' | 'timedeal';
export interface Recommendation {
  id: RecommendationId;
  /** 지금 설정과 다른 값을 추천하는가 */
  changed: boolean;
  /** 설정에 바로 반영할 수 있는 추천만 패치를 가진다(대기 순서·타임딜은 전략 제안) */
  patch: Partial<Settings> | null;
}

export interface CustomerRow extends CustomerScore {
  name: string;
  phoneTail: string;
}

export interface Insights {
  period: { from: Ms; to: Ms; weeks: number };
  kpis: {
    reservations: number;
    cancelRate: number;
    noShowRate: number;
    reconfirmResponseRate: number;
    offerAcceptRate: number;
    vacancies: number;
    fillRate: number;
    medianAcceptMin: number;
  };
  heatmap: HeatCell[];
  hotspots: HeatCell[];
  reconfirm: { stats: ReconfirmStat[]; rec: ReconfirmRec };
  offerLatency: LatencyStats;
  offerWindow: OfferWindowRec;
  pull: { stats: PullStat[]; rec: PullRec };
  waitOrder: WaitOrderSim;
  timedeal: TimedealBand[];
  customers: { total: number; top: CustomerRow[]; watch: CustomerRow[] };
  recommendations: Recommendation[];
  /** 현재 설정(비교 기준) */
  settings: Pick<Settings, 'reconfirmDayBeforeHour' | 'reconfirmHoursBefore' | 'reconfirmDeadlineMinutes' | 'offerMinutes' | 'pullDiscountPct'>;
}

export function buildInsights(h: History, s: Settings, hourlyPrice: number, openHour = 10, closeHour = 24): Insights {
  const res = h.reservations;
  const heatmap = lossHeatmap(res, openHour, closeHour);
  const rStats = reconfirmStats(h.reconfirms);
  const rRec = recommendReconfirm(rStats, s);
  const lat = offerLatency(h.offers);
  const ow = recommendOfferMinutes(lat, s.offerMinutes);
  const pStats = pullDiscountStats(h.offers, hourlyPrice);
  const pRec = recommendPullDiscount(pStats, s.pullDiscountPct);
  const scores = customerScores(h);
  const wo = waitOrderSim(h.vacancies, scores);
  const td = timedealStats(h.timedeals);
  const names = new Map(h.customers.map((c) => [c.id, c]));
  const row = (c: CustomerScore): CustomerRow => ({ ...c, name: names.get(c.customerId)?.name ?? `손님 ${c.customerId}`, phoneTail: names.get(c.customerId)?.phoneTail ?? '----' });

  return {
    period: { from: h.from, to: h.to, weeks: Math.round((h.to - h.from) / (7 * 86_400_000)) },
    kpis: {
      reservations: res.length,
      cancelRate: ratio(res.filter((r) => r.status === 'CANCELLED').length, res.length),
      noShowRate: ratio(res.filter((r) => r.status === 'NO_SHOW').length, res.length),
      reconfirmResponseRate: ratio(h.reconfirms.filter((r) => r.responded).length, h.reconfirms.length),
      offerAcceptRate: ratio(h.offers.filter((o) => o.outcome === 'ACCEPTED').length, h.offers.length),
      vacancies: h.vacancies.length,
      fillRate: ratio(h.vacancies.filter((v) => v.filled).length, h.vacancies.length),
      medianAcceptMin: lat.median,
    },
    heatmap,
    hotspots: hotspots(heatmap),
    reconfirm: { stats: rStats, rec: rRec },
    offerLatency: lat,
    offerWindow: ow,
    pull: { stats: pStats, rec: pRec },
    waitOrder: wo,
    timedeal: td,
    customers: {
      total: scores.length,
      top: scores.filter((c) => c.visits >= 5).slice(0, 5).map(row),
      watch: scores.filter((c) => c.noShows >= 2).sort((a, b) => b.noShows - a.noShows || a.score - b.score).slice(0, 5).map(row),
    },
    recommendations: [
      { id: 'reconfirm', changed: rRec.changed, patch: rRec.patch },
      { id: 'offerWindow', changed: ow.changed, patch: ow.patch },
      { id: 'waitOrder', changed: wo.byScore > wo.byRegistration, patch: null },
      { id: 'pullDiscount', changed: pRec.changed, patch: pRec.patch },
      { id: 'timedeal', changed: td.some((b) => b.best !== null && b.best > 0), patch: null },
    ],
    settings: {
      reconfirmDayBeforeHour: s.reconfirmDayBeforeHour,
      reconfirmHoursBefore: s.reconfirmHoursBefore,
      reconfirmDeadlineMinutes: s.reconfirmDeadlineMinutes,
      offerMinutes: s.offerMinutes,
      pullDiscountPct: s.pullDiscountPct,
    },
  };
}
