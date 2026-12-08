import { ArrowLeftRight, Bell, CalendarCheck2, LogOut, ShieldCheck } from 'lucide-react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { cancelReservationAction, cancelWaitlistAction, logoutAction, verifyPhoneAction } from '@/app/actions';
import { ActionForm, Submit } from '@/components/ActionForm';
import { StoreHeader } from '@/components/customer';
import { Badge, Empty, Field, SectionTitle, btn, inputCls, statusTone } from '@/components/ui';
import { fmtPhone, fmtRange, fmtTime } from '@/lib/format';
import { verifiedPhone } from '@/lib/session';
import { db, getStoreBySlug, myPage, sync } from '@/lib/service';

const STATUS: Record<string, string> = {
  CONFIRMED: '예약', CHECKED_IN: '체크인 완료', NO_SHOW: '노쇼', CANCELLED: '취소됨', MOVED: '변경됨', NOSHOW_REVOKED: '노쇼 취소',
};
const card = 'rounded-[20px] bg-white shadow-[0_1px_2px_rgba(28,25,23,0.05),0_8px_24px_-16px_rgba(28,25,23,0.18)] ring-1 ring-stone-200/70';

export default async function MePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const d = db();
  const now = sync(d);
  const store = getStoreBySlug(d, slug);
  if (!store) notFound();
  const phone = await verifiedPhone();

  if (!phone) {
    return (
      <main className="pb-20">
        <StoreHeader store={store} active="me" />
        <div className="mx-auto max-w-lg px-4 pt-6">
          <div className={`${card} p-5`}>
            <span className="grid size-11 place-items-center rounded-2xl bg-teal-50 text-teal-700">
              <ShieldCheck className="size-5" aria-hidden />
            </span>
            <h2 className="mt-3 text-lg font-bold tracking-tight">내 예약 조회</h2>
            <p className="mt-1 text-sm text-stone-500">예약할 때 쓴 번호로 인증해 주세요.</p>
            <ActionForm action={verifyPhoneAction} className="mt-4 grid gap-3">
              <input type="hidden" name="next" value={`/s/${slug}/me`} />
              <Field label="휴대폰 번호">
                <input name="phone" required inputMode="tel" autoComplete="tel" className={inputCls} placeholder="010-0000-0000" />
              </Field>
              <Field label="인증번호" hint="데모에서는 인증번호가 항상 123456이에요.">
                <input name="code" required inputMode="numeric" maxLength={6} autoComplete="one-time-code" className={inputCls} placeholder="6자리" />
              </Field>
              <Submit className="mt-1 w-full">확인</Submit>
            </ActionForm>
          </div>
        </div>
      </main>
    );
  }

  const page = myPage(d, phone, now);
  const reservations = page.reservations.filter((r) => r.storeId === store.id);
  const waitlists = page.waitlists.filter((w) => w.storeId === store.id);
  const groups = [...new Set(waitlists.map((w) => w.groupId))].map((g) => waitlists.filter((w) => w.groupId === g));
  const sourceOf = (id: number | null) => reservations.find((r) => r.id === id);

  return (
    <main className="pb-20">
      <StoreHeader store={store} active="me" />
      <div className="mx-auto grid max-w-lg gap-6 px-4 pt-5">
        <div className="flex items-center justify-between gap-2 text-sm">
          <span className="flex flex-wrap items-center gap-2">
            <b className="text-base">{page.customer?.name ?? '고객'}님</b>
            <span className="text-stone-500 tabular-nums">{fmtPhone(phone)}</span>
            {page.customer && page.customer.noShowCount > 0 && <Badge tone="noshow">노쇼 {page.customer.noShowCount}회</Badge>}
          </span>
          <form action={logoutAction}>
            <input type="hidden" name="next" value={`/s/${slug}/me`} />
            <button className={`${btn('ghost')} gap-1 text-stone-500`}>
              <LogOut className="size-3.5" aria-hidden />
              다른 번호로 조회
            </button>
          </form>
        </div>

        <section>
          <SectionTitle aside={`${reservations.length}건`}>
            <span className="flex items-center gap-1.5"><CalendarCheck2 className="size-4 text-teal-600" aria-hidden />예약</span>
          </SectionTitle>
          {reservations.length === 0 ? (
            <Empty>
              이 매장 예약이 없어요.{' '}
              <Link className="font-semibold text-teal-800 underline" href={`/s/${slug}`}>시간표 보기</Link>
            </Empty>
          ) : (
            <ul className="grid gap-3">
              {reservations.map((r) => (
                <li key={r.id} className={`${card} p-4 ${r.status !== 'CONFIRMED' && r.status !== 'CHECKED_IN' ? 'opacity-70' : ''}`}>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-bold tabular-nums">{r.resourceName} · {fmtRange(r.startAt, r.endAt)}</p>
                      <p className="mt-0.5 text-xs text-pretty text-stone-500">
                        {[r.menu, r.partySize ? `${r.partySize}명` : null, r.source === 'PULL' && r.movedFromStart ? `${fmtTime(r.movedFromStart)}에서 앞당김` : null,
                          r.discountPct > 0 ? `현장 ${r.discountPct}% 할인` : null, r.cancelReason === 'NO_RECONFIRM' ? '재확인 무응답 자동 취소' : null]
                          .filter(Boolean).join(' · ') || ' '}
                      </p>
                    </div>
                    <Badge tone={statusTone(r.status)}>{STATUS[r.status]}</Badge>
                  </div>
                  {r.status === 'CONFIRMED' && r.startAt > now && (
                    <div className="mt-3 flex flex-wrap items-start gap-2">
                      <Link className={`${btn('secondary')} gap-1.5`} href={`/s/${slug}?change=${r.id}`}>
                        <ArrowLeftRight className="size-4" aria-hidden />
                        다른 시간으로 변경 대기
                      </Link>
                      <ActionForm action={cancelReservationAction} compact toast>
                        <input type="hidden" name="reservationId" value={r.id} />
                        <Submit variant="danger">예약 취소</Submit>
                      </ActionForm>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>

        <section>
          <SectionTitle aside={`${groups.length}건`}>
            <span className="flex items-center gap-1.5"><Bell className="size-4 text-stone-500" aria-hidden />대기</span>
          </SectionTitle>
          {groups.length === 0 ? (
            <Empty>등록한 대기가 없어요.</Empty>
          ) : (
            <ul className="grid gap-3">
              {groups.map((g) => {
                const src = sourceOf(g[0].sourceReservationId);
                return (
                  <li key={g[0].groupId} className={`${card} flex items-start justify-between gap-2 p-4`}>
                    <div className="grid gap-1 text-sm">
                      {src && !g.some((w) => w.rank === 1) && (
                        <p className="flex items-center gap-2 tabular-nums text-stone-500">
                          <span className="rounded-md bg-teal-50 px-1.5 py-0.5 text-[11px] font-bold text-teal-800">1순위</span>
                          {src.resourceName} {fmtRange(src.startAt, src.endAt)} · 지금 예약
                        </p>
                      )}
                      {g.map((w) => (
                        <p key={w.id} className="flex items-center gap-2 tabular-nums">
                          <span className={`rounded-md px-1.5 py-0.5 text-[11px] font-bold ${w.rank === 1 ? 'bg-teal-50 text-teal-800' : 'bg-orange-50 text-orange-800'}`}>{w.rank}순위</span>
                          {w.resourceName} {fmtRange(w.startAt, w.endAt)}
                        </p>
                      ))}
                      {g[0].sourceReservationId && (
                        <p className="mt-1 text-xs text-stone-500">
                          2순위 자리가 나면 {src ? `${src.resourceName} ${fmtTime(src.startAt)} 예약에서` : '기존 예약에서'} 옮기고, 지금 예약은 풀려요
                        </p>
                      )}
                    </div>
                    <ActionForm action={cancelWaitlistAction} compact toast>
                      <input type="hidden" name="groupId" value={g[0].groupId} />
                      <Submit variant="ghost">대기 취소</Submit>
                    </ActionForm>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </main>
  );
}
