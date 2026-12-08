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

export default async function MePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const d = db();
  const now = sync(d);
  const store = getStoreBySlug(d, slug);
  if (!store) notFound();
  const phone = await verifiedPhone();

  if (!phone) {
    return (
      <main className="pb-16">
        <StoreHeader store={store} active="me" />
        <div className="mx-auto max-w-lg px-4 pt-4">
          <SectionTitle>내 예약 조회</SectionTitle>
          <ActionForm action={verifyPhoneAction} className="grid gap-3 rounded-xl border border-stone-200 bg-white p-4">
            <input type="hidden" name="next" value={`/s/${slug}/me`} />
            <Field label="휴대폰 번호">
              <input name="phone" required inputMode="tel" autoComplete="tel" className={inputCls} placeholder="010-0000-0000" />
            </Field>
            <Field label="인증번호" hint="데모에서는 인증번호가 항상 123456이에요.">
              <input name="code" required inputMode="numeric" maxLength={6} autoComplete="one-time-code" className={inputCls} placeholder="6자리" />
            </Field>
            <Submit>확인</Submit>
          </ActionForm>
        </div>
      </main>
    );
  }

  const page = myPage(d, phone, now);
  const reservations = page.reservations.filter((r) => r.storeId === store.id);
  const waitlists = page.waitlists.filter((w) => w.storeId === store.id);
  const groups = [...new Set(waitlists.map((w) => w.groupId))].map((g) => waitlists.filter((w) => w.groupId === g));

  return (
    <main className="pb-16">
      <StoreHeader store={store} active="me" />
      <div className="mx-auto grid max-w-lg gap-6 px-4 pt-4">
        <div className="flex items-center justify-between text-sm">
          <span>
            <b>{page.customer?.name ?? '고객'}</b> · {fmtPhone(phone)}
            {page.customer && page.customer.noShowCount > 0 && <span className="ml-2"><Badge tone="noshow">노쇼 {page.customer.noShowCount}회</Badge></span>}
          </span>
          <form action={logoutAction}>
            <input type="hidden" name="next" value={`/s/${slug}/me`} />
            <button className="min-h-9 text-xs text-stone-500 underline">다른 번호로 조회</button>
          </form>
        </div>

        <section>
          <SectionTitle>예약</SectionTitle>
          {reservations.length === 0 ? (
            <Empty>이 매장 예약이 없어요. <Link className="underline" href={`/s/${slug}`}>시간표 보기</Link></Empty>
          ) : (
            <ul className="divide-y divide-stone-200 rounded-xl border border-stone-200 bg-white">
              {reservations.map((r) => (
                <li key={r.id} className="p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-semibold">{r.resourceName} · {fmtRange(r.startAt, r.endAt)}</p>
                      <p className="mt-0.5 text-xs text-stone-500">
                        {[r.menu, r.partySize ? `${r.partySize}명` : null, r.source === 'PULL' && r.movedFromStart ? `${fmtTime(r.movedFromStart)}에서 앞당김` : null,
                          r.discountPct > 0 ? `현장 ${r.discountPct}% 할인` : null, r.cancelReason === 'NO_RECONFIRM' ? '재확인 무응답 자동 취소' : null]
                          .filter(Boolean).join(' · ')}
                      </p>
                    </div>
                    <Badge tone={statusTone(r.status)}>{STATUS[r.status]}</Badge>
                  </div>
                  {r.status === 'CONFIRMED' && r.startAt > now && (
                    <div className="mt-3 flex flex-wrap items-start gap-2">
                      <ActionForm action={cancelReservationAction} compact>
                        <input type="hidden" name="reservationId" value={r.id} />
                        <Submit variant="danger">예약 취소</Submit>
                      </ActionForm>
                      <Link className={btn('secondary')} href={`/s/${slug}?change=${r.id}`}>다른 시간으로 변경 대기</Link>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>

        <section>
          <SectionTitle>대기</SectionTitle>
          {groups.length === 0 ? (
            <Empty>등록한 대기가 없어요.</Empty>
          ) : (
            <ul className="divide-y divide-stone-200 rounded-xl border border-stone-200 bg-white">
              {groups.map((g) => (
                <li key={g[0].groupId} className="flex items-start justify-between gap-2 p-4">
                  <div className="text-sm">
                    {g.map((w) => (
                      <p key={w.id}><b className="mr-1 text-teal-800">{w.rank}순위</b>{w.resourceName} {fmtRange(w.startAt, w.endAt)}</p>
                    ))}
                    {g[0].sourceReservationId && <p className="mt-1 text-xs text-stone-500">기존 예약을 옮기는 변경 대기</p>}
                  </div>
                  <ActionForm action={cancelWaitlistAction} compact>
                    <input type="hidden" name="groupId" value={g[0].groupId} />
                    <Submit variant="ghost">대기 취소</Submit>
                  </ActionForm>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </main>
  );
}
