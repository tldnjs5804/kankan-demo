import { checkinAction } from '@/app/actions';
import { ActionForm, Submit } from '@/components/ActionForm';
import { Field, inputCls } from '@/components/ui';
import { verifyQrToken } from '@/lib/engine';
import { db, getStoreById, sync } from '@/lib/service';
import { qrSecret } from '@/lib/service/repo';

/** QR 스캔 후 화면: 토큰을 먼저 확인하고, 전화번호 인증으로 오늘 예약을 출석 처리한다. */
export default async function CheckinPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token = '' } = await searchParams;
  const d = db();
  const now = sync(d);
  const v = verifyQrToken(token, now, qrSecret(d));

  if (!v.ok) {
    return (
      <main className="mx-auto max-w-md px-4 py-8">
        <h1 className="text-xl font-bold">체크인할 수 없어요</h1>
        <p role="alert" className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
          {v.reason === 'EXPIRED' ? 'QR 코드가 만료되었어요. 매장 화면의 새 QR을 다시 스캔해 주세요.' : '올바르지 않은 QR 코드예요.'}
        </p>
      </main>
    );
  }
  const store = getStoreById(d, v.storeId)!;
  return (
    <main className="mx-auto max-w-md px-4 py-8">
      <p className="text-xs font-semibold text-stone-500">{store.name}</p>
      <h1 className="mt-1 text-xl font-bold tracking-tight">체크인</h1>
      <p className="mt-1 text-sm text-stone-600">예약 시작 {store.settings.checkinWindowMinutes}분 전부터 {store.settings.checkinWindowMinutes}분 후까지 체크인할 수 있어요.</p>
      <ActionForm action={checkinAction} className="mt-5 grid gap-3 rounded-xl border border-stone-200 bg-white p-4" hideOnSuccess>
        <input type="hidden" name="token" value={token} />
        <Field label="휴대폰 번호">
          <input name="phone" required inputMode="tel" autoComplete="tel" className={inputCls} placeholder="010-0000-0000" />
        </Field>
        <Field label="인증번호" hint="데모에서는 인증번호가 항상 123456이에요.">
          <input name="code" required inputMode="numeric" maxLength={6} autoComplete="one-time-code" className={inputCls} placeholder="6자리" />
        </Field>
        <Submit>체크인</Submit>
      </ActionForm>
    </main>
  );
}
