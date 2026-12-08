import { notFound } from 'next/navigation';
import { timedealAction } from '@/app/actions';
import { ActionForm, Submit } from '@/components/ActionForm';
import { IdentityFields, StoreHeader, UsageFields } from '@/components/customer';
import { Badge, Empty, SectionTitle } from '@/components/ui';
import { HOUR } from '@/lib/engine';
import { REASON_LABEL, fmtDate, fmtDuration, fmtEnd, fmtTime } from '@/lib/format';
import { db, getStoreBySlug, sync, timedeals } from '@/lib/service';

export default async function DealsPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const d = db();
  const now = sync(d);
  const store = getStoreBySlug(d, slug);
  if (!store) notFound();
  const deals = timedeals(d, store, now);

  return (
    <main className="pb-16">
      <StoreHeader store={store} active="deals" />
      <div className="mx-auto max-w-lg px-4 pt-4">
        <SectionTitle aside="대기·당김 안내가 끝나고 남은 빈 칸">타임딜</SectionTitle>
        {deals.length === 0 ? (
          <Empty>지금은 타임딜이 없어요. 취소나 노쇼로 빈 칸이 남으면 여기에 올라와요.</Empty>
        ) : (
          <ul className="grid gap-3">
            {deals.map((v) => {
              const left = v.endAt - v.effectiveStart;
              return (
                <li key={v.id} className="rounded-xl border border-orange-200 bg-white p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-bold">{v.resourceName} · {fmtDate(v.effectiveStart)} {fmtTime(v.effectiveStart)}~{fmtEnd(v.endAt)}</p>
                      <p className="mt-0.5 text-xs text-stone-500">남은 시간 {fmtDuration(left)} · {REASON_LABEL[v.reason]}</p>
                    </div>
                    <Badge tone="deal">타임딜</Badge>
                  </div>
                  <details className="mt-3">
                    <summary className="cursor-pointer text-sm font-semibold text-teal-800">이 시간 예약하기</summary>
                    <ActionForm action={timedealAction} className="mt-3 grid gap-3" hideOnSuccess successHref={`/s/${slug}/me`} successLabel="내 예약 보기">
                      <input type="hidden" name="vacancyId" value={v.id} />
                      <UsageFields store={store} maxHours={Math.max(1, Math.floor(left / HOUR))} />
                      <IdentityFields />
                      <Submit>타임딜 예약</Submit>
                    </ActionForm>
                  </details>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </main>
  );
}
