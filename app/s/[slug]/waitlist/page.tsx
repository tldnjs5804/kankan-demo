import Link from 'next/link';
import { notFound } from 'next/navigation';
import { waitlistAction } from '@/app/actions';
import { ActionForm, Submit } from '@/components/ActionForm';
import { IdentityFields, StoreHeader, UsageFields } from '@/components/customer';
import { Field, SectionTitle, inputCls } from '@/components/ui';
import { DAY, kstDayStart } from '@/lib/engine';
import { fmtDate, fmtDateTime, fmtTime } from '@/lib/format';
import { verifiedPhone } from '@/lib/session';
import { db, getResources, getStoreBySlug, slotGrid, sync } from '@/lib/service';
import { findReservations, getCustomerByPhone, getResource } from '@/lib/service/repo';

export default async function WaitlistPage({ params, searchParams }: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ r?: string; t?: string; src?: string }>;
}) {
  const { slug } = await params;
  const sp = await searchParams;
  const d = db();
  const now = sync(d);
  const store = getStoreBySlug(d, slug);
  if (!store) notFound();
  const resource = getResources(d, store.id).find((x) => x.id === Number(sp.r));
  const startAt = Number(sp.t);
  if (!resource || !Number.isFinite(startAt)) notFound();

  // 2순위 후보: 같은 날·다음 날의 마감 칸
  const day0 = kstDayStart(startAt);
  const options = [day0, day0 + DAY].flatMap((day) =>
    slotGrid(d, store, day, now).rows.flatMap((row) =>
      row.cells
        .filter((c) => (c.state === 'held' || c.state === 'processing') && !(row.resource.id === resource.id && c.startAt === startAt))
        .map((c) => ({ value: `${row.resource.id}:${c.startAt}`, label: `${row.resource.name} ${fmtDate(c.startAt)} ${fmtTime(c.startAt)}` })),
    ),
  );

  // 기존 예약을 옮기는 "변경 대기"(내 예약 → 시간표 → 마감 칸)
  const phone = await verifiedPhone();
  const me = phone ? getCustomerByPhone(d, phone) : null;
  const src = sp.src && me ? findReservations(d, "r.id = ? AND r.customer_id = ? AND r.status = 'CONFIRMED'", [Number(sp.src), me.id])[0] : undefined;

  return (
    <main className="pb-16">
      <StoreHeader store={store} active="book" />
      <div className="mx-auto max-w-lg px-4 pt-4">
        <SectionTitle>{src ? '변경 대기 등록' : '대기 등록'}</SectionTitle>
        <ActionForm action={waitlistAction} className="grid gap-4 rounded-xl border border-stone-200 bg-white p-4" hideOnSuccess successHref="/demo#inbox" successLabel="문자함 보기">
          <input type="hidden" name="store" value={slug} />
          <input type="hidden" name="rank1Resource" value={resource.id} />
          <input type="hidden" name="rank1Start" value={startAt} />
          {src && <input type="hidden" name="sourceReservationId" value={src.id} />}

          <div className="rounded-lg bg-stone-50 p-3 text-sm">
            <p><span className="mr-2 font-bold text-teal-800">1순위</span>{resource.name} {fmtDateTime(startAt)}부터</p>
            {src && (
              <p className="mt-1 text-stone-600">
                옮길 예약: {getResource(d, src.resourceId)?.name} {fmtDateTime(src.startAt)} — 자리가 나서 확정하면 이 예약은 취소돼요.
              </p>
            )}
          </div>

          <Field label="2순위 (선택)">
            <select name="rank2" className={inputCls} defaultValue="">
              <option value="">선택 안 함</option>
              {options.map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </select>
          </Field>
          <p className="rounded-md bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">
            2순위로 변경되면 1순위 대기는 종료됩니다.
          </p>

          <UsageFields store={store} />
          <IdentityFields defaultPhone={phone} />

          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" name="consent" required className="mt-0.5 size-4 accent-teal-700" />
            <span>자리가 나면 문자(알림톡)로 안내받는 데 동의합니다. 안내 후 응답 시간 안에 확정하지 않으면 다음 분께 넘어가요.</span>
          </label>
          <Submit>대기 등록</Submit>
        </ActionForm>
        <Link href={`/s/${slug}`} className="mt-4 inline-block text-sm text-stone-600 underline">시간표로 돌아가기</Link>
      </div>
    </main>
  );
}
