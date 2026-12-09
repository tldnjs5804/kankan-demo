'use server';
// 서버 액션: 폼 입력을 서비스 호출로 옮기고 결과를 ActionResult로 돌려준다.
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { clearVerifiedPhone, setVerifiedPhone, verifiedPhone } from '@/lib/session';
import * as svc from '@/lib/service';
import { DomainError, toResult, type ActionResult } from '@/lib/service/errors';

type Prev = ActionResult | null;
/** 같은 사이트 경로만 허용(//host, /\host 같은 우회 차단). */
const safeNext = (n: string) => (/^\/(?![/\\])[\w\-/?=&.%]*$/.test(n) ? n : '/');
const str = (f: FormData, k: string) => String(f.get(k) ?? '');
const num = (f: FormData, k: string) => (f.get(k) === null || f.get(k) === '' ? undefined : Number(f.get(k)));

function run(fn: () => { message: string }): ActionResult {
  const r = toResult(fn) as ActionResult;
  revalidatePath('/', 'layout');
  return r;
}

/** "리소스ID:시작시각" 형식의 칸 값을 읽는다. 비어 있으면 null. */
const target = (v: string) => {
  if (!v) return null;
  const [r, t] = v.split(':').map(Number);
  return Number.isFinite(r) && Number.isFinite(t) ? { resourceId: r, startAt: t } : null;
};

export async function bookAction(_: Prev, f: FormData): Promise<ActionResult> {
  // 지금 예약하는 빈 칸이 1순위, 함께 거는 대기는 2순위 한 칸뿐이다.
  const rank2 = target(str(f, 'rank2'));
  const withWait = f.get('withWait') === 'on';
  if (withWait && !rank2) return { ok: false, message: '2순위로 기다릴 시간을 골라 주세요.' };
  const waitlist = withWait && rank2 ? { consent: f.get('consent') === 'on', rank2 } : null;
  return run(() =>
    svc.bookWithWaitlist(svc.db(), {
      storeSlug: str(f, 'store'), resourceId: Number(str(f, 'resourceId')), startAt: Number(str(f, 'startAt')),
      hours: num(f, 'hours'), menu: str(f, 'menu') || null, partySize: num(f, 'partySize') ?? null,
      name: str(f, 'name'), phone: str(f, 'phone'), code: str(f, 'code'),
      waitlist,
    }),
  );
}

export async function timedealAction(_: Prev, f: FormData): Promise<ActionResult> {
  return run(() =>
    svc.bookTimedeal(svc.db(), {
      vacancyId: Number(str(f, 'vacancyId')), hours: num(f, 'hours'), menu: str(f, 'menu') || null,
      partySize: num(f, 'partySize') ?? null, name: str(f, 'name'), phone: str(f, 'phone'), code: str(f, 'code'),
    }),
  );
}

export async function waitlistAction(_: Prev, f: FormData): Promise<ActionResult> {
  // 마감 칸만 기다리면 1순위. 기존 예약에서 옮기는 변경 대기라면 기존 예약이 1순위, 고른 칸이 2순위.
  const slot = { resourceId: Number(str(f, 'rank1Resource')), startAt: Number(str(f, 'rank1Start')) };
  const sourceReservationId = num(f, 'sourceReservationId') ?? null;
  return run(() =>
    svc.registerWaitlist(svc.db(), {
      storeSlug: str(f, 'store'), name: str(f, 'name'), phone: str(f, 'phone'), code: str(f, 'code'),
      consent: f.get('consent') === 'on', hours: num(f, 'hours'), menu: str(f, 'menu') || null, partySize: num(f, 'partySize') ?? null,
      ...(sourceReservationId ? { rank2: slot } : { rank1: slot }),
      sourceReservationId,
    }),
  );
}

/** 내 예약 조회: 인증번호 확인 후 쿠키 발급 */
export async function verifyPhoneAction(_: Prev, f: FormData): Promise<ActionResult> {
  let phone: string;
  try {
    svc.verifyCode(str(f, 'code'));
    phone = svc.requirePhone(str(f, 'phone'));
  } catch (e) {
    return { ok: false, message: e instanceof DomainError ? e.message : '확인하지 못했어요.' };
  }
  await setVerifiedPhone(phone);
  redirect(safeNext(str(f, 'next')));
}

export async function logoutAction(f: FormData) {
  await clearVerifiedPhone();
  redirect(safeNext(str(f, 'next')));
}

async function withPhone(fn: (phone: string) => { message: string }): Promise<ActionResult> {
  const phone = await verifiedPhone();
  if (!phone) return { ok: false, message: '전화번호 인증이 필요해요.' };
  return run(() => fn(phone));
}

export async function cancelReservationAction(_: Prev, f: FormData): Promise<ActionResult> {
  return withPhone((phone) => svc.cancelByCustomer(svc.db(), { phone, reservationId: Number(str(f, 'reservationId')) }));
}

export async function cancelWaitlistAction(_: Prev, f: FormData): Promise<ActionResult> {
  return withPhone((phone) => svc.cancelWaitlistGroup(svc.db(), { phone, groupId: Number(str(f, 'groupId')) }));
}

export async function acceptOfferAction(_: Prev, f: FormData): Promise<ActionResult> {
  return run(() => svc.acceptOffer(svc.db(), str(f, 'token')));
}
export async function declineOfferAction(_: Prev, f: FormData): Promise<ActionResult> {
  return run(() => svc.declineOffer(svc.db(), str(f, 'token')));
}
export async function reconfirmAction(_: Prev, f: FormData): Promise<ActionResult> {
  return run(() => svc.respondReconfirm(svc.db(), str(f, 'token'), str(f, 'answer') === 'YES' ? 'YES' : 'NO'));
}
export async function checkinAction(_: Prev, f: FormData): Promise<ActionResult> {
  return run(() => svc.checkinWithQr(svc.db(), { qrToken: str(f, 'token'), phone: str(f, 'phone'), code: str(f, 'code') }));
}

// ── 사장님 ──
export async function ownerCheckinAction(_: Prev, f: FormData): Promise<ActionResult> {
  return run(() => svc.ownerCheckin(svc.db(), Number(str(f, 'reservationId'))));
}
export async function ownerRevokeNoShowAction(_: Prev, f: FormData): Promise<ActionResult> {
  return run(() => svc.ownerRevokeNoShow(svc.db(), Number(str(f, 'reservationId'))));
}
export async function ownerDiscountAction(_: Prev, f: FormData): Promise<ActionResult> {
  return run(() => svc.ownerToggleDiscount(svc.db(), Number(str(f, 'reservationId'))));
}
export async function settingsAction(_: Prev, f: FormData): Promise<ActionResult> {
  const patch: Record<string, unknown> = {};
  for (const [k, v] of f.entries()) if (k !== 'store' && !k.startsWith('$')) patch[k] = v;
  // 체크박스는 꺼지면 전송되지 않는다
  for (const k of ['reconfirmEnabled', 'pullEnabled']) patch[k] = f.get(k) === 'on';
  return run(() => svc.updateSettings(svc.db(), str(f, 'store'), patch));
}
/** 데이터 최적화 패널의 "추천값 적용": 보낸 설정 키만 바꾸고 나머지(켜기/끄기 포함)는 건드리지 않는다. */
const INSIGHT_KEYS = ['reconfirmDayBeforeHour', 'reconfirmHoursBefore', 'offerMinutes', 'pullDiscountPct'] as const;
/** 시연창은 연습실 데모 매장만 바꾼다(폼의 store 값은 믿지 않는다). */
const INSIGHT_STORE = 'practice';
export async function applyInsightAction(_: Prev, f: FormData): Promise<ActionResult> {
  const patch: Record<string, unknown> = {};
  for (const k of INSIGHT_KEYS) {
    const v = str(f, k).trim();
    if (v !== '') patch[k] = v; // 빈 값이 Number('') = 0 으로 들어가지 않게
  }
  if (Object.keys(patch).length === 0) return { ok: false, message: '적용할 값이 없어요.' };
  return run(() => {
    svc.updateSettings(svc.db(), INSIGHT_STORE, patch);
    return { message: `${str(f, 'label') || '설정'}: 데모 매장(연습실)에 반영했어요.` };
  });
}

// ── 데모 ──
export async function clockAction(f: FormData) {
  const d = svc.db();
  const op = str(f, 'op');
  if (op === 'next') svc.jumpToNextEvent(d);
  else if (op === 'freeze') svc.setFrozen(d, true);
  else if (op === 'play') svc.setFrozen(d, false);
  else {
    const minutes = Number(op);
    if (Number.isFinite(minutes) && minutes > 0 && minutes <= 24 * 60) svc.advanceClock(d, minutes * 60_000);
  }
  revalidatePath('/', 'layout');
}

export async function resetAction() {
  svc.seed(svc.db());
  await clearVerifiedPhone();
  revalidatePath('/', 'layout');
  redirect('/demo');
}
