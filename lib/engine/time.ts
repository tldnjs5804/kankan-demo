import { HOUR, type Ms } from './types';

export const DAY: Ms = 24 * HOUR;
const KST_OFFSET: Ms = 9 * HOUR;

/** t가 속한 한국 날짜의 00:00(KST) 시각 */
export const kstDayStart = (t: Ms): Ms => Math.floor((t + KST_OFFSET) / DAY) * DAY - KST_OFFSET;
export const sameKstDay = (a: Ms, b: Ms): boolean => kstDayStart(a) === kstDayStart(b);
/** 0~23 */
export const kstHour = (t: Ms): number => Math.floor((t - kstDayStart(t)) / HOUR);

export interface Range {
  startAt: Ms;
  endAt: Ms;
}

export const overlaps = (a: Range, b: Range): boolean => a.startAt < b.endAt && b.startAt < a.endAt;
export const contains = (outer: Range, inner: Range): boolean =>
  inner.startAt >= outer.startAt && inner.endAt <= outer.endAt;

/** a에서 b를 뺀 나머지 구간들(길이 0인 구간은 버린다) */
export function subtract(a: Range, b: Range | null): Range[] {
  if (!b || !overlaps(a, b)) return a.endAt > a.startAt ? [{ startAt: a.startAt, endAt: a.endAt }] : [];
  const out: Range[] = [];
  if (b.startAt > a.startAt) out.push({ startAt: a.startAt, endAt: b.startAt });
  if (b.endAt < a.endAt) out.push({ startAt: b.endAt, endAt: a.endAt });
  return out;
}
