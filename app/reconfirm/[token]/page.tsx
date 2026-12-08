import { reconfirmAction } from '@/app/actions';
import { ActionForm, Submit } from '@/components/ActionForm';
import { fmtRange, fmtTime } from '@/lib/format';
import { db, reconfirmView, sync } from '@/lib/service';

/** 재확인 링크: "갑니다 / 취소할게요" */
export default async function ReconfirmPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const d = db();
  sync(d);
  const v = reconfirmView(d, token);
  if (!v) {
    return (
      <main className="mx-auto max-w-md px-4 py-8">
        <h1 className="text-lg font-bold">유효하지 않은 링크예요</h1>
      </main>
    );
  }
  const r = v.reservation;
  const deadline = r.startAt - v.store.settings.reconfirmDeadlineMinutes * 60_000;
  const closed = r.status !== 'CONFIRMED';
  return (
    <main className="mx-auto max-w-md px-4 py-8">
      <p className="text-xs font-semibold text-stone-500">{v.store.name}</p>
      <h1 className="mt-1 text-xl font-bold tracking-tight">{v.customer.name}님, 예약에 오시나요?</h1>
      <p className="mt-4 rounded-xl border border-stone-200 bg-white p-4 font-semibold">
        {v.resourceName} · {fmtRange(r.startAt, r.endAt)}
        {r.menu ? ` · ${r.menu}` : ''}
        {r.partySize ? ` · ${r.partySize}명` : ''}
      </p>

      {closed ? (
        <p role="status" className="mt-5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          {r.cancelReason === 'NO_RECONFIRM' ? '응답 마감이 지나 예약이 자동 취소되었어요.' : '이미 처리된 예약이에요.'}
        </p>
      ) : r.reconfirmed ? (
        <p role="status" className="mt-5 rounded-xl border border-teal-200 bg-teal-50 p-4 text-sm text-teal-900">확인했어요. 이따 뵐게요!</p>
      ) : (
        <>
          <p className="mt-3 text-sm text-stone-600"><b>{fmtTime(deadline)}</b>까지 응답이 없으면 자동으로 취소돼요.</p>
          <ActionForm action={reconfirmAction} className="mt-5 grid grid-cols-2 gap-2" hideOnSuccess successHref={`/s/${v.store.slug}/me`} successLabel="내 예약 보기">
            <input type="hidden" name="token" value={token} />
            <Submit name="answer" value="YES">갑니다</Submit>
            <Submit name="answer" value="NO" variant="danger">취소할게요</Submit>
          </ActionForm>
        </>
      )}
    </main>
  );
}
