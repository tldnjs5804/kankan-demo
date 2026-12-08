// 고객 "내 예약" 조회용 인증 쿠키: 인증번호 확인을 마친 전화번호를 HMAC 서명해 보관한다(로그인 없음).
import { createHmac, timingSafeEqual } from 'node:crypto';
import { cookies } from 'next/headers';
import { db } from './service';
import { qrSecret } from './service/repo';

const COOKIE = 'kk_phone';
const sign = (phone: string) => createHmac('sha256', `session:${qrSecret(db())}`).update(phone).digest('base64url').slice(0, 22);

export async function setVerifiedPhone(phone: string) {
  (await cookies()).set(COOKIE, `${phone}.${sign(phone)}`, { httpOnly: true, sameSite: 'lax', path: '/', maxAge: 60 * 60 * 24 });
}

export async function clearVerifiedPhone() {
  (await cookies()).delete(COOKIE);
}

export async function verifiedPhone(): Promise<string | null> {
  const raw = (await cookies()).get(COOKIE)?.value;
  if (!raw) return null;
  const [phone, sig] = raw.split('.');
  if (!phone || !sig) return null;
  const a = Buffer.from(sign(phone));
  const b = Buffer.from(sig);
  return a.length === b.length && timingSafeEqual(a, b) ? phone : null;
}
