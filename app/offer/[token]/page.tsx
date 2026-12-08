import Link from 'next/link';
import { acceptOfferAction, declineOfferAction } from '@/app/actions';
import { ActionForm, Submit } from '@/components/ActionForm';
import { AutoRefresh } from '@/components/AutoRefresh';
import { Badge } from '@/components/ui';
import { fmtDuration, fmtEnd, fmtRange, fmtTime } from '@/lib/format';
import { db, offerView, sync } from '@/lib/service';

/** 알림 링크 화면: "변경 확정" 한 번으로 끝. 정보 재입력 없음. */
export default async function OfferPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const d = db();
  const now = sync(d);
  const view = offerView(d, token, now);

  if (!view) {
    return (
      <Shell>
        <h1 className="text-lg font-bold">유효하지 않은 링크예요</h1>
        <p className="mt-2 text-sm text-stone-600">문자에 있는 링크를 다시 확인해 주세요.</p>
      </Shell>
    );
  }
  const { offer, state, store, target, from, customer } = view;
  const isPull = offer.kind === 'PULL';

  return (
    <Shell>
      <AutoRefresh ms={15000} />
      <p className="text-xs font-semibold text-stone-500">{store.name}</p>
      <h1 className="mt-1 text-xl font-bold tracking-tight">
        {isPull ? '예약을 앞당길 수 있어요' : '기다리던 자리가 났어요'}
      </h1>
      <p className="mt-1 text-sm text-stone-600">{customer.name}님</p>

      <dl className="mt-5 grid gap-2 rounded-xl border border-stone-200 bg-white p-4 text-sm">
        {from && (
          <div className="flex justify-between gap-3">
            <dt className="text-stone-500">{isPull ? '지금 예약' : '기존 예약'}</dt>
            <dd className="text-right text-stone-500 line-through decoration-stone-400">{from.resourceName} {fmtRange(from.startAt, from.endAt)}</dd>
          </div>
        )}
        <div className="flex justify-between gap-3">
          <dt className="text-stone-500">{from ? '바뀔 예약' : '예약'}</dt>
          <dd className="text-right font-bold text-stone-900">{target.resourceName} {fmtRange(target.startAt, target.endAt)}</dd>
        </div>
        {isPull && (
          <div className="flex justify-between gap-3">
            <dt className="text-stone-500">혜택</dt>
            <dd className="text-right font-semibold text-teal-800">{store.vertical.pullBenefit(offer.discountPct)}</dd>
          </div>
        )}
      </dl>

      {state === 'PENDING' && (
        <>
          <p className="mt-4 text-sm">
            <Badge tone="pending">응답 대기</Badge>{' '}
            <b>{fmtTime(offer.expiresAt)}</b>까지 확정해 주세요 (남은 시간 약 {fmtDuration(view.remainingMs)}). 그 뒤에는 다음 분께 넘어가요.
          </p>
          <ActionForm action={acceptOfferAction} className="mt-5" hideOnSuccess successHref={`/s/${store.slug}/me`} successLabel="내 예약 보기">
            <input type="hidden" name="token" value={token} />
            <Submit className="w-full text-base">{isPull ? '앞당기기 확정' : '변경 확정'}</Submit>
          </ActionForm>
          <ActionForm action={declineOfferAction} className="mt-2 text-center" hideOnSuccess>
            <input type="hidden" name="token" value={token} />
            <Submit variant="ghost">이번엔 넘길게요</Submit>
          </ActionForm>
        </>
      )}
      {state === 'ACCEPTED' && <Notice tone="ok" title="확정된 제안이에요">{fmtTime(target.startAt)}~{fmtEnd(target.endAt)}에 뵐게요.</Notice>}
      {state === 'EXPIRED' && <Notice tone="warn" title="응답 시간이 지났어요">이 자리는 다음 대기자에게 안내되었어요. 대기는 계속 유지돼요.</Notice>}
      {state === 'TAKEN' && <Notice tone="warn" title="다른 분이 먼저 확정했어요">아쉽지만 이 자리는 마감되었어요. 다음 기회에 다시 알려드릴게요.</Notice>}
      {state === 'DECLINED' && <Notice tone="muted" title="넘긴 제안이에요">다음 분께 안내했어요.</Notice>}

      <Link href={`/s/${store.slug}/me`} className="mt-6 inline-block text-sm text-stone-600 underline">내 예약 보기</Link>
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return <main className="mx-auto max-w-md px-4 py-8">{children}</main>;
}

function Notice({ tone, title, children }: { tone: 'ok' | 'warn' | 'muted'; title: string; children: React.ReactNode }) {
  const cls = { ok: 'border-teal-200 bg-teal-50 text-teal-900', warn: 'border-amber-200 bg-amber-50 text-amber-900', muted: 'border-stone-200 bg-stone-100 text-stone-700' }[tone];
  return (
    <div role="status" className={`mt-5 rounded-xl border p-4 ${cls}`}>
      <p className="font-bold">{title}</p>
      <p className="mt-1 text-sm">{children}</p>
    </div>
  );
}
