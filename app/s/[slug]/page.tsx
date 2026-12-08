import Link from 'next/link';
import { notFound } from 'next/navigation';
import { bookAction } from '@/app/actions';
import { ActionForm, Submit } from '@/components/ActionForm';
import { IdentityFields, StoreHeader, UsageFields } from '@/components/customer';
import { Badge, SectionTitle } from '@/components/ui';
import { DAY, HOUR, kstDayStart } from '@/lib/engine';
import { dayFromKey, dayKey, fmtDate, fmtDateTime, fmtEnd, fmtTime } from '@/lib/format';
import { verifiedPhone } from '@/lib/session';
import { db, getStoreBySlug, slotGrid, sync, type CellState } from '@/lib/service';
import { findReservations, getCustomerByPhone, getResource } from '@/lib/service/repo';

const CELL: Record<CellState, { cls: string; label: string }> = {
  free: { cls: 'bg-white text-teal-800 ring-1 ring-stone-300 hover:bg-teal-50 hover:ring-teal-500', label: '예약 가능' },
  held: { cls: 'bg-stone-200 text-stone-500 hover:bg-stone-300', label: '마감 · 대기' },
  processing: { cls: 'bg-sky-50 text-sky-800 ring-dashed hover:bg-sky-100', label: '대기 안내 중' },
  timedeal: { cls: 'bg-orange-100 text-orange-900 hover:bg-orange-200', label: '타임딜' },
  past: { cls: 'bg-stone-100 text-stone-300', label: '지남' },
  closed: { cls: 'bg-stone-100 text-stone-300', label: '-' },
};

export default async function StorePage({ params, searchParams }: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ d?: string; r?: string; t?: string; change?: string }>;
}) {
  const { slug } = await params;
  const sp = await searchParams;
  const d = db();
  const now = sync(d);
  const store = getStoreBySlug(d, slug);
  if (!store) notFound();
  const today = kstDayStart(now);
  const day = (sp.d && dayFromKey(sp.d)) || today;
  const grid = slotGrid(d, store, day, now);
  const selR = Number(sp.r);
  const selT = Number(sp.t);
  const sel = grid.rows.find((x) => x.resource.id === selR)?.cells.find((c) => c.startAt === selT && c.state === 'free');
  const selRes = grid.rows.find((x) => x.resource.id === selR)?.resource;
  const days = [0, 1, 2].map((i) => today + i * DAY);

  // 변경 대기 모드: 내 예약에서 "다른 시간으로 변경 대기"로 들어온 경우
  const phone = await verifiedPhone();
  const me = phone ? getCustomerByPhone(d, phone) : null;
  const changing = sp.change && me
    ? findReservations(d, "r.id = ? AND r.customer_id = ? AND r.store_id = ? AND r.status = 'CONFIRMED'", [Number(sp.change), me.id, store.id])[0]
    : undefined;
  const keep = (extra: string) => `/s/${slug}?d=${dayKey(day)}${changing ? `&change=${changing.id}` : ''}${extra}`;

  const cellHref = (resourceId: number, startAt: number, state: CellState) => {
    if (state === 'held' || state === 'processing') return `/s/${slug}/waitlist?r=${resourceId}&t=${startAt}${changing ? `&src=${changing.id}` : ''}`;
    if (changing) return null;
    if (state === 'free') return `${keep(`&r=${resourceId}&t=${startAt}`)}#book`;
    if (state === 'timedeal') return `/s/${slug}/deals`;
    return null;
  };

  return (
    <main className="pb-16">
      <StoreHeader store={store} active="book" />
      <div className="mx-auto max-w-lg px-4">
        {changing && (
          <div className="mt-4 rounded-lg bg-teal-50 p-3 text-sm text-teal-900 ring-1 ring-teal-200">
            <b>변경 대기</b>: {getResource(d, changing.resourceId)?.name} {fmtDateTime(changing.startAt)} 예약을 옮길 마감 칸을 골라 주세요.{' '}
            <Link href={`/s/${slug}/me`} className="underline">그만두기</Link>
          </div>
        )}
        <div className="mt-4 flex gap-2" role="tablist" aria-label="날짜">
          {days.map((t, i) => (
            <Link
              key={t}
              href={`/s/${slug}?d=${dayKey(t)}${changing ? `&change=${changing.id}` : ''}`}
              role="tab"
              aria-selected={t === day}
              className={`flex min-h-10 flex-1 items-center justify-center rounded-lg text-sm font-semibold ${
                t === day ? 'bg-stone-900 text-white' : 'bg-white text-stone-700 ring-1 ring-stone-300'
              }`}
            >
              {i === 0 ? '오늘' : i === 1 ? '내일' : '모레'} {fmtDate(t)}
            </Link>
          ))}
        </div>

        <div className="mt-4 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-stone-600" aria-hidden>
          {(['free', 'held', 'processing', 'timedeal'] as const).map((s) => (
            <span key={s} className="flex items-center gap-1">
              <span className={`inline-block size-3 rounded-sm ${CELL[s].cls}`} />
              {CELL[s].label}
            </span>
          ))}
        </div>

        <table className="mt-2 w-full table-fixed border-separate border-spacing-1">
          <caption className="sr-only">{fmtDate(day)} {store.vertical.resourceLabel}별 시간표</caption>
          <thead>
            <tr>
              <th className="w-12" />
              {grid.rows.map((row) => (
                <th key={row.resource.id} scope="col" className="truncate pb-1 text-xs font-semibold text-stone-700">
                  {row.resource.name}
                  {row.resource.capacity ? <span className="block text-[10px] font-normal text-stone-500">최대 {row.resource.capacity}명</span> : null}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {grid.hours.map((h, hi) => (
              <tr key={h}>
                <th scope="row" className="pr-1 text-right align-middle font-mono text-xs font-normal text-stone-500">
                  {String(h).padStart(2, '0')}:00
                </th>
                {grid.rows.map((row) => {
                  const c = row.cells[hi];
                  const href = cellHref(row.resource.id, c.startAt, c.state);
                  const selected = sel && selR === row.resource.id && selT === c.startAt;
                  const cls = `flex h-10 items-center justify-center rounded-md text-[11px] font-semibold ${CELL[c.state].cls} ${selected ? 'outline-2 outline-teal-700' : ''}`;
                  const label = `${row.resource.name} ${String(h).padStart(2, '0')}:00 ${CELL[c.state].label}`;
                  return (
                    <td key={row.resource.id}>
                      {href ? (
                        <Link href={href} className={cls} aria-label={label}>
                          {c.state === 'free' ? '' : CELL[c.state].label}
                        </Link>
                      ) : (
                        <span className={cls} aria-label={label}>{c.state === 'free' || c.state === 'past' ? '' : CELL[c.state].label}</span>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>

        <section id="book" className="mt-6">
          {sel && selRes ? (
            <>
              <SectionTitle aside={<Badge tone="accent">{store.vertical.usageLabel} 예약</Badge>}>
                {selRes.name} · {fmtDate(sel.startAt)} {fmtTime(sel.startAt)}부터
              </SectionTitle>
              <ActionForm action={bookAction} className="grid gap-4 rounded-xl border border-stone-200 bg-white p-4" hideOnSuccess successHref={`/s/${slug}/me`} successLabel="내 예약 보기">
                <input type="hidden" name="store" value={slug} />
                <input type="hidden" name="resourceId" value={selRes.id} />
                <input type="hidden" name="startAt" value={sel.startAt} />
                <UsageFields store={store} maxHours={Math.max(1, Math.round((day + store.closeHour * HOUR - sel.startAt) / HOUR))} />
                <IdentityFields defaultPhone={phone} />
                <Submit>예약 확정</Submit>
              </ActionForm>
            </>
          ) : (
            <p className="rounded-lg bg-white px-3 py-4 text-center text-sm text-stone-600 ring-1 ring-stone-200">
              빈 칸을 누르면 예약, 마감 칸을 누르면 대기 등록이에요. 영업 {store.openHour}:00~{fmtEnd(day + store.closeHour * HOUR)}
            </p>
          )}
        </section>
      </div>
    </main>
  );
}
