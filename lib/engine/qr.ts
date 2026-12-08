// 체크인 QR 토큰: storeId와 30초 구간 번호에 HMAC 서명. 현재 구간과 직전 구간(입력 여유)만 유효.
import { createHmac, timingSafeEqual } from 'node:crypto';
import { QR_PERIOD, type Ms } from './types';

const sign = (payload: string, secret: string) =>
  createHmac('sha256', secret).update(payload).digest('base64url').slice(0, 22);

export const qrWindow = (now: Ms): number => Math.floor(now / QR_PERIOD);

export function makeQrToken(storeId: number, now: Ms, secret: string): string {
  const payload = `${storeId}.${qrWindow(now)}`;
  return `${payload}.${sign(payload, secret)}`;
}

export function verifyQrToken(
  token: string,
  now: Ms,
  secret: string,
): { ok: true; storeId: number } | { ok: false; reason: 'EXPIRED' | 'INVALID' } {
  const m = /^(\d{1,9})\.(\d{1,15})\.([A-Za-z0-9_-]{22})$/.exec(token);
  if (!m) return { ok: false, reason: 'INVALID' };
  const expected = Buffer.from(sign(`${m[1]}.${m[2]}`, secret));
  const given = Buffer.from(m[3]);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return { ok: false, reason: 'INVALID' };
  const win = Number(m[2]);
  const cur = qrWindow(now);
  if (win > cur) return { ok: false, reason: 'INVALID' };
  if (cur - win > 1) return { ok: false, reason: 'EXPIRED' };
  return { ok: true, storeId: Number(m[1]) };
}
