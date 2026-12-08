import { ChevronDown, Flame, Hourglass } from 'lucide-react';
import { notFound } from 'next/navigation';
import { timedealAction } from '@/app/actions';
import { ActionForm, Submit } from '@/components/ActionForm';
import { IdentityFields, StoreHeader, UsageFields } from '@/components/customer';
import { Empty } from '@/components/ui';
import { HOUR } from '@/lib/engine';
import { REASON_LABEL, fmtDate, fmtDuration, fmtEnd, fmtTime } from '@/lib/format';
import { verifiedPhone } from '@/lib/session';
import { db, getStoreBySlug, sync, timedeals } from '@/lib/service';

export default async function DealsPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const d = db();
  const now = sync(d);
  const store = getStoreBySlug(d, slug);
  if (!store) notFound();
  const deals = timedeals(d, store, now);
  const phone = await verifiedPhone();

  return (
    <main className="pb-20">
      <StoreHeader store={store} active="deals" />
      <div className="mx-auto max-w-lg px-4 pt-5">
        <h2 className="flex items-center gap-1.5 text-base font-bold tracking-tight">
          <Flame className="size-4 text-orange-500" aria-hidden /> 지금 바로 쓸 수 있는 빈 시간
        </h2>
        <p className="mt-1 text-sm text-pretty text-stone-500">대기·당김 안내가 끝나고도 남은 칸이에요. 먼저 예약하는 분이 가져가요.</p>
        {deals.length === 0 ? (
          <div className="mt-4">
            <Empty>지금은 타임딜이 없어요. 취소나 노쇼로 빈 칸이 남으면 여기에 올라와요.</Empty>
          </div>
        ) : (
          <ul className="mt-4 grid gap-3">
            {deals.map((v) => {
              const left = v.endAt - v.effectiveStart;
              return (
                <li key={v.id} className="overflow-hidden rounded-[20px] bg-white shadow-[0_1px_2px_rgba(28,25,23,0.05),0_8px_24px_-16px_rgba(234,88,12,0.35)] ring-1 ring-orange-200/70">
                  <div className="flex items-center gap-3 p-4">
                    <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-orange-400 to-rose-500 text-white">
                      <Flame className="size-5" aria-hidden />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="font-bold tabular-nums">
                        {v.resourceName} · {fmtTime(v.effectiveStart)}–{fmtEnd(v.endAt)}
                      </p>
                      <p className="mt-0.5 flex items-center gap-1 text-xs text-stone-500">
                        <Hourglass className="size-3" aria-hidden />
                        {fmtDate(v.effectiveStart)} · 남은 시간 {fmtDuration(left)} · {REASON_LABEL[v.reason]}
                      </p>
                    </div>
                  </div>
                  <details className="group border-t border-orange-100">
                    <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between px-4 text-sm font-semibold text-orange-700 [&::-webkit-details-marker]:hidden">
                      이 시간 예약하기
                      <ChevronDown className="size-4 transition-transform duration-200 group-open:rotate-180" aria-hidden />
                    </summary>
                    <ActionForm action={timedealAction} className="grid gap-4 px-4 pb-4" hideOnSuccess successHref={`/s/${slug}/me`} successLabel="내 예약 보기">
                      <input type="hidden" name="vacancyId" value={v.id} />
                      <UsageFields store={store} maxHours={Math.max(1, Math.floor(left / HOUR))} />
                      <IdentityFields defaultPhone={phone} />
                      <Submit className="w-full">타임딜 예약</Submit>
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
