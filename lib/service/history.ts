// 시연용 가상 매장 이력(12주) 생성기: 시드가 같으면 항상 같은 기록을 만든다. DB에는 쓰지 않는다.
// 실제 매장 데이터가 아니므로 화면에는 반드시 "가상 이력"이라고 표시한다.
// 패턴은 현장에서 흔히 말하는 경향을 단순화해 넣었다: 금·토 저녁 노쇼↑, 전날 이른 저녁 문자 응답↑, 할인 10% 근처에서 당김 수락 포화.
import { DAY } from '../engine/time';
import { HOUR, type Ms } from '../engine/types';
import { timeBandOf, type HistCustomer, type HistOffer, type HistReconfirm, type HistReservation, type HistTimedeal, type HistVacancy, type History, type TimeBand } from '../engine/insights';

/** mulberry32: 작고 결정적인 의사난수 */
function prng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SURNAMES = ['김', '이', '박', '최', '정', '강', '조', '윤', '장', '임', '한', '오', '서', '신', '권', '황', '안', '송'];
const GIVEN = ['민준', '서연', '도윤', '하은', '시우', '지유', '주원', '서윤', '하준', '지민', '예준', '수아', '지호', '채원', '현우', '다은', '준서', '윤서', '건우', '소율'];

/** 재확인 문자 시점별 응답 확률(가정) */
const DAY_BEFORE_RESPONSE: Record<number, number> = { 19: 0.82, 20: 0.71, 21: 0.62 };
const SAME_DAY_RESPONSE: Record<number, number> = { 1: 0.9, 2: 0.73, 3: 0.84 };
/** 당김 할인율별 수락 확률(가정) */
const PULL_ACCEPT: Record<number, number> = { 0: 0.16, 5: 0.3, 10: 0.47, 15: 0.4 };
/** 타임딜 시간대·할인율별 판매 확률(가정) */
const TIMEDEAL_SOLD: Record<TimeBand, Record<number, number>> = {
  WEEKDAY_DAY: { 0: 0.2, 10: 0.34, 20: 0.63, 30: 0.68 },
  WEEKDAY_EVENING: { 0: 0.45, 10: 0.68, 20: 0.7, 30: 0.73 },
  WEEKEND: { 0: 0.72, 10: 0.76, 20: 0.79, 30: 0.8 },
};

export interface HistoryOptions {
  seed: number;
  weeks: number;
  resources: number;
  openHour: number;
  closeHour: number;
  /** 이력의 끝(이 시각 이전까지 생성). 보통 오늘 00:00 KST */
  end: Ms;
}

export function generateHistory(o: HistoryOptions): History {
  const rnd = prng(o.seed);
  const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rnd() * xs.length)];
  const from = o.end - o.weeks * 7 * DAY;

  // 손님 120명: 대부분 성실, 일부는 노쇼가 잦거나 문자에 늦게 답한다
  const customers: (HistCustomer & { flake: number; respond: number; weight: number })[] = Array.from({ length: 120 }, (_, i) => {
    const u = rnd();
    return {
      id: i + 1,
      name: `${pick(SURNAMES)}${pick(GIVEN)}`,
      phoneTail: String(1000 + Math.floor(rnd() * 9000)),
      flake: u < 0.06 ? 4 : u < 0.2 ? 1.6 : 0.6,
      respond: 0.2 + rnd() * 0.75,
      weight: 0.3 + rnd() * 2,
    };
  });
  const totalWeight = customers.reduce((s, c) => s + c.weight, 0);
  const someone = () => {
    let x = rnd() * totalWeight;
    for (const c of customers) if ((x -= c.weight) <= 0) return c;
    return customers[customers.length - 1];
  };
  const someoneElse = (not: Set<number>) => {
    for (let k = 0; k < 20; k++) {
      const c = someone();
      if (!not.has(c.id)) return c;
    }
    return someone();
  };

  const reservations: HistReservation[] = [];
  const reconfirms: HistReconfirm[] = [];
  const offers: HistOffer[] = [];
  const vacancies: HistVacancy[] = [];
  const timedeals: HistTimedeal[] = [];

  const latency = () => Math.min(15, Math.max(1, Math.ceil(-Math.log(1 - rnd()) * 2.6)));

  for (let day = from; day < o.end; day += DAY) {
    const weekday = (new Date(day + 9 * HOUR).getUTCDay() + 6) % 7;
    const weekend = weekday >= 5;
    for (let res = 0; res < o.resources; res++) {
      for (let h = o.openHour; h < o.closeHour; h++) {
        const evening = h >= 18;
        const busy = weekend ? (h >= 12 ? 0.68 : 0.4) : evening ? 0.62 : 0.32;
        if (rnd() >= busy) continue;
        const startAt = day + h * HOUR;
        const c = someone();
        const hot = (weekday === 4 || weekday === 5) && h >= 19;
        const pNoShow = (hot ? 0.15 : 0.035) * c.flake;
        const pCancel = hot ? 0.13 : 0.07;
        const u = rnd();
        const status: HistReservation['status'] = u < pNoShow ? 'NO_SHOW' : u < pNoShow + pCancel ? 'CANCELLED' : 'DONE';
        reservations.push({ startAt, status, customerId: c.id });

        // 재확인 문자: 시점을 돌려 가며 보낸 기록(전날·당일 각 1회)
        const dh = pick([19, 20, 21]);
        const sh = pick([1, 2, 3]);
        const lean = status === 'NO_SHOW' ? 0.55 : 1;
        reconfirms.push({ timing: { kind: 'DAY_BEFORE', hour: dh }, responded: rnd() < DAY_BEFORE_RESPONSE[dh] * lean, customerId: c.id });
        reconfirms.push({ timing: { kind: 'SAME_DAY', hoursBefore: sh }, responded: rnd() < SAME_DAY_RESPONSE[sh] * lean, customerId: c.id });

        if (status === 'DONE') continue;
        // 공실: 대기자에게 한 명씩 → (없거나 모두 거절) 당김 → 타임딜
        const n = Math.floor(rnd() * 4);
        const used = new Set<number>([c.id]);
        const cands = Array.from({ length: n }, () => {
          const x = someoneElse(used);
          used.add(x.id);
          return x;
        });
        let filled = false;
        if (status === 'CANCELLED') {
          for (const w of cands) {
            const ok = rnd() < w.respond;
            offers.push({ kind: 'WAITLIST', customerId: w.id, discountPct: 0, outcome: ok ? 'ACCEPTED' : rnd() < 0.7 ? 'EXPIRED' : 'DECLINED', latencyMin: ok ? latency() : null });
            if (ok) {
              filled = true;
              break;
            }
          }
          // 당김: 같은 방 뒷시간 손님에게 차례로(최대 3명). 할인율은 주마다 바꿔 가며 운영한 기록
          const pct = [0, 5, 10, 15][Math.floor((day - from) / (7 * DAY)) % 4];
          for (let k = 0; !filled && k < 3 && rnd() < 0.85; k++) {
            const p = someoneElse(used);
            used.add(p.id);
            const ok = rnd() < PULL_ACCEPT[pct];
            offers.push({ kind: 'PULL', customerId: p.id, discountPct: pct, outcome: ok ? 'ACCEPTED' : rnd() < 0.6 ? 'EXPIRED' : 'DECLINED', latencyMin: ok ? latency() : null });
            filled = ok;
          }
        }
        if (!filled) {
          const band = timeBandOf(startAt);
          const pct = pick([0, 10, 20, 30]);
          const sold = rnd() < TIMEDEAL_SOLD[band][pct];
          timedeals.push({ band, discountPct: pct, sold });
          filled = sold;
        }
        vacancies.push({ candidates: status === 'CANCELLED' ? cands.map((x) => x.id) : [], filled });
      }
    }
  }

  return {
    from,
    to: o.end,
    customers: customers.map(({ id, name, phoneTail }) => ({ id, name, phoneTail })),
    reservations,
    reconfirms,
    offers,
    vacancies,
    timedeals,
  };
}
