// 한국 시간 표시와 고객 표시 형식
import { HOUR, MIN, type Ms } from './engine/types';

const WEEK = ['일', '월', '화', '수', '목', '금', '토'];
const pad = (n: number) => String(n).padStart(2, '0');

const parts = (t: Ms) => {
  const d = new Date(t + 9 * HOUR); // KST를 UTC 필드로 읽는다
  return { y: d.getUTCFullYear(), mo: d.getUTCMonth() + 1, d: d.getUTCDate(), w: d.getUTCDay(), h: d.getUTCHours(), mi: d.getUTCMinutes() };
};

export const fmtTime = (t: Ms) => {
  const p = parts(t);
  return `${pad(p.h)}:${pad(p.mi)}`;
};
/** 종료 시각: 자정은 24:00으로 표시 */
export const fmtEnd = (t: Ms) => {
  const p = parts(t);
  return p.h === 0 && p.mi === 0 ? '24:00' : `${pad(p.h)}:${pad(p.mi)}`;
};
export const fmtDate = (t: Ms) => {
  const p = parts(t);
  return `${p.mo}/${p.d}(${WEEK[p.w]})`;
};
export const fmtDateTime = (t: Ms) => `${fmtDate(t)} ${fmtTime(t)}`;
export const fmtRange = (s: Ms, e: Ms) => `${fmtDate(s)} ${fmtTime(s)}~${fmtEnd(e)}`;
export const fmtClock = (t: Ms) => {
  const p = parts(t);
  return `${p.y}-${pad(p.mo)}-${pad(p.d)} ${pad(p.h)}:${pad(p.mi)}:${pad(new Date(t).getUTCSeconds())}`;
};
export const fmtDuration = (ms: Ms) => {
  const m = Math.round(ms / MIN);
  if (m < 60) return `${m}분`;
  return m % 60 === 0 ? `${m / 60}시간` : `${Math.floor(m / 60)}시간 ${m % 60}분`;
};
/** YYYY-MM-DD (KST) */
export const dayKey = (t: Ms) => {
  const p = parts(t);
  return `${p.y}-${pad(p.mo)}-${pad(p.d)}`;
};
export const dayFromKey = (key: string): Ms | null => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
  if (!m) return null;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) - 9 * HOUR;
};

export const normalizePhone = (raw: string) => raw.replace(/\D/g, '');
export const isValidPhone = (p: string) => /^01[016789]\d{7,8}$/.test(p);
export const phoneTail = (p: string) => p.slice(-4);
export const fmtPhone = (p: string) =>
  p.length === 11 ? `${p.slice(0, 3)}-${p.slice(3, 7)}-${p.slice(7)}` : p;
/** 사장님 앱 표기: "홍길동 (뒷자리 1234)" — 생년월일 없이 동명이인 구분 */
export const customerLabel = (name: string, phone: string) => `${name} (뒷자리 ${phoneTail(phone)})`;

export const REASON_LABEL: Record<string, string> = {
  CUSTOMER_CANCEL: '고객 취소',
  NO_SHOW: '노쇼',
  NO_RECONFIRM: '재확인 무응답',
  PULLED_FORWARD: '당김으로 빈 자리',
  RANK_MOVED: '대기 이동으로 빈 자리',
};
export const STAGE_LABEL: Record<string, string> = {
  RANK1: '1순위 대기 제안',
  RANK2: '2순위 대기 제안',
  PULL: '당김 제안',
  TIMEDEAL: '타임딜',
};
