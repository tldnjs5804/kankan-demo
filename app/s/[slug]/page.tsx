import { ArrowLeftRight } from 'lucide-react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { BookingBoard } from '@/components/BookingBoard';
import { StoreHeader } from '@/components/customer';
import { DAY, HOUR, kstDayStart } from '@/lib/engine';
import { dayFromKey, dayKey, fmtDateTime } from '@/lib/format';
import { verifiedPhone } from '@/lib/session';
import { db, getStoreBySlug, slotGrid, sync } from '@/lib/service';
import { findReservations, getCustomerByPhone, getResource } from '@/lib/service/repo';

const WEEK = ['일', '월', '화', '수', '목', '금', '토'];

/** 고객 예약 화면: 날짜를 고르고, 자원별 시간 칩에서 바로 예약하거나 대기를 건다. */
export default async function StorePage({ params, searchParams }: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ d?: string; change?: string }>;
}) {
  const { slug } = await params;
  const sp = await searchParams;
  const d = db();
  const now = sync(d);
  const store = getStoreBySlug(d, slug);
  if (!store) notFound();
  const today = kstDayStart(now);
  const days = Array.from({ length: 7 }, (_, i) => today + i * DAY);
  const day = (sp.d && dayFromKey(sp.d)) || today;
  const grid = slotGrid(d, store, day, now);
  const freeCount = (t: number) => slotGrid(d, store, t, now).rows.reduce((n, r) => n + r.cells.filter((c) => c.state === 'free').length, 0);

  // 변경 대기 모드: 내 예약에서 "다른 시간으로 변경 대기"로 들어온 경우
  const phone = await verifiedPhone();
  const me = phone ? getCustomerByPhone(d, phone) : null;
  const changing = sp.change && me
    ? findReservations(d, "r.id = ? AND r.customer_id = ? AND r.store_id = ? AND r.status = 'CONFIRMED'", [Number(sp.change), me.id, store.id])[0]
    : undefined;
  const q = (t: number) => `/s/${slug}?d=${dayKey(t)}${changing ? `&change=${changing.id}` : ''}`;
  const v = store.vertical;

  return (
    <main className="pb-20">
      <StoreHeader store={store} active="book" />
      <div className="mx-auto max-w-lg px-4">
        {changing && (
          <div className="mt-4 flex items-start gap-3 rounded-2xl bg-teal-50 p-4 text-sm text-teal-950 ring-1 ring-teal-100">
            <ArrowLeftRight className="mt-0.5 size-4 shrink-0 text-teal-700" aria-hidden />
            <p className="text-pretty">
              <b>{getResource(d, changing.resourceId)?.name} {fmtDateTime(changing.startAt)}</b> 예약을 옮길 마감 칸을 골라 주세요. 자리가 나서 옮겨지면 지금 예약은 풀려요.{' '}
              <Link href={`/s/${slug}/me`} className="font-semibold underline">그만두기</Link>
            </p>
          </div>
        )}

        <nav className="-mx-4 mt-4 flex snap-x gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none]" aria-label="날짜 선택">
          {days.map((t, i) => {
            const on = t === day;
            const n = freeCount(t);
            const dt = new Date(t + 9 * HOUR);
            const w = dt.getUTCDay();
            return (
              <Link
                key={t}
                href={q(t)}
                aria-current={on ? 'date' : undefined}
                className={`flex w-[60px] shrink-0 snap-start flex-col items-center rounded-2xl py-2.5 transition-[background-color,box-shadow,color] duration-150 ${
                  on ? 'bg-stone-900 text-white shadow-[0_8px_20px_-10px_rgba(28,25,23,0.8)]' : 'bg-white text-stone-700 ring-1 ring-stone-200 hover:ring-stone-300'
                }`}
              >
                <span className={`text-[11px] font-medium ${on ? 'text-stone-300' : w === 0 ? 'text-rose-500' : w === 6 ? 'text-sky-600' : 'text-stone-400'}`}>
                  {i === 0 ? '오늘' : i === 1 ? '내일' : WEEK[w]}
                </span>
                <span className="text-lg leading-tight font-bold tabular-nums">{dt.getUTCDate()}</span>
                <span className={`mt-0.5 text-[10px] tabular-nums ${on ? 'text-teal-300' : n ? 'text-teal-700' : 'text-stone-300'}`}>{n ? `빈 ${n}` : '마감'}</span>
              </Link>
            );
          })}
        </nav>

        <BookingBoard
          key={`${day}-${changing?.id ?? ''}`}
          slug={slug}
          rows={grid.rows.map((r) => ({ resource: { id: r.resource.id, name: r.resource.name, capacity: r.resource.capacity }, cells: r.cells }))}
          vertical={{ resourceLabel: v.resourceLabel, usageLabel: v.usageLabel, durations: v.durations, menus: v.menus, partySize: v.partySize }}
          closeAt={day + store.closeHour * HOUR}
          offerMinutes={store.settings.offerMinutes}
          defaultPhone={phone}
          change={changing ? { id: changing.id, label: `${getResource(d, changing.resourceId)?.name ?? ''} ${fmtDateTime(changing.startAt)}` } : null}
        />
      </div>
    </main>
  );
}
