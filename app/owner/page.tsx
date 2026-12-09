import { CalendarCheck2, CalendarX2, Clock3, Receipt } from 'lucide-react';
import Link from 'next/link';
import { ownerCheckinAction, ownerDiscountAction, ownerRevokeNoShowAction } from '@/app/actions';
import { ActionForm, Submit } from '@/components/ActionForm';
import { AutoRefresh } from '@/components/AutoRefresh';
import { WeekChart } from '@/components/WeekChart';
import { Badge, Empty, SectionTitle, TONE, statusTone } from '@/components/ui';
import { HOUR } from '@/lib/engine';
import { REASON_LABEL, STAGE_LABEL, customerLabel, fmtDate, fmtDateTime, fmtEnd, fmtTime } from '@/lib/format';
import { db, getStoreBySlug, getStores, ownerDashboard, sync } from '@/lib/service';
import { PLANS, breakEven } from '@/lib/plans';

const won = (n: number) => n.toLocaleString('ko-KR');

/** 사장님 앱: 오늘 타임라인, 공실과 사유, 진행 중인 제안, 현장 할인 대상, 노쇼 고객, 이번 주 요약. */
export default async function OwnerPage({ searchParams }: { searchParams: Promise<{ store?: string }> }) {
  const { store: slug } = await searchParams;
  const d = db();
  const now = sync(d);
  const stores = getStores(d);
  const store = (slug && getStoreBySlug(d, slug)) || stores[0];
  const v = store.vertical;
  const dash = ownerDashboard(d, store, now);
  const fillRate = dash.stats.vacancies ? Math.round((dash.stats.filled / dash.stats.vacancies) * 100) : 0;
  const dayStart = dash.day + v.openHour * HOUR;
  const span = (v.closeHour - v.openHour) * HOUR;
  const pos = (t: number) => Math.min(100, Math.max(0, ((t - dayStart) / span) * 100));
  const hours = Array.from({ length: v.closeHour - v.openHour + 1 }, (_, i) => v.openHour + i);
  const todayRows = dash.timeline
    .flatMap((row) => row.items.flatMap((i) => (i.kind === 'reservation' && i.status !== 'CANCELLED' ? [{ ...i, resourceName: row.resource.name }] : [])))
    .sort((a, b) => a.startAt - b.startAt);

  return (
    <main className="mx-auto max-w-6xl px-4 pb-16">
      <AutoRefresh ms={10000} />
      <header className="flex flex-wrap items-end justify-between gap-3 pt-5">
        <div>
          <p className="text-xs font-semibold text-stone-500">사장님 앱 · {fmtDate(now)} {fmtTime(now)} 기준</p>
          <h1 className="text-xl font-bold tracking-tight">{store.name}</h1>
        </div>
        <nav className="flex flex-wrap gap-1 rounded-lg bg-stone-200/70 p-1 text-sm" aria-label="매장 선택">
          {stores.map((s) => (
            <Link
              key={s.id}
              href={`/owner?store=${s.slug}`}
              aria-current={s.id === store.id ? 'page' : undefined}
              className={`inline-flex min-h-9 items-center rounded-md px-3 font-semibold ${s.id === store.id ? 'bg-white text-stone-900 shadow-sm' : 'text-stone-600 hover:text-stone-900'}`}
            >
              {s.vertical.label}
            </Link>
          ))}
          <Link href="/owner/flow" className="inline-flex min-h-9 items-center rounded-md px-3 font-semibold text-teal-800 hover:text-teal-950">
            한눈에 보기
          </Link>
          <Link href={`/owner/settings?store=${store.slug}`} className="inline-flex min-h-9 items-center rounded-md px-3 font-semibold text-stone-600 hover:text-stone-900">
            설정
          </Link>
        </nav>
      </header>

      <section className="mt-5 grid gap-3 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]" aria-label="이번 주 요약">
        <div className="grid grid-cols-3 gap-3 lg:grid-cols-1">
          {(
            [
              [CalendarX2, '이번 주 공실', `${dash.stats.vacancies}`, '건', 'text-orange-600 bg-orange-50'],
              [CalendarCheck2, '다시 채운 공실', `${dash.stats.filled}`, `건 · ${fillRate}%`, 'text-teal-700 bg-teal-50'],
              [Clock3, '회수한 시간', `${dash.stats.recoveredHours}`, '시간', 'text-stone-700 bg-stone-100'],
            ] as const
          ).map(([Icon, k, val, unit, tone]) => (
            <div key={k} className="flex flex-col gap-2 rounded-2xl bg-white p-4 shadow-[0_1px_2px_rgba(28,25,23,0.05)] ring-1 ring-stone-200/70 lg:flex-row lg:items-center lg:gap-4">
              <span className={`grid size-9 place-items-center rounded-xl ${tone}`}>
                <Icon className="size-[18px]" aria-hidden />
              </span>
              <div>
                <p className="text-xs text-stone-500">{k}</p>
                <p className="text-2xl font-bold tracking-tight tabular-nums">
                  {val}
                  <span className="ml-0.5 text-xs font-medium text-stone-500">{unit}</span>
                </p>
              </div>
            </div>
          ))}
        </div>
        <div className="rounded-2xl bg-white p-4 shadow-[0_1px_2px_rgba(28,25,23,0.05)] ring-1 ring-stone-200/70">
          <h2 className="text-sm font-bold tracking-tight">요일별 공실과 회복</h2>
          <WeekChart data={dash.week} />
        </div>
      </section>

      <section className="mt-3 rounded-2xl bg-white p-4 shadow-[0_1px_2px_rgba(28,25,23,0.05)] ring-1 ring-stone-200/70" aria-label="이번 달 되찾은 매출">
        <div className="flex flex-wrap items-start gap-4">
          <span className="grid size-9 place-items-center rounded-xl bg-stone-100 text-stone-700">
            <Receipt className="size-[18px]" aria-hidden />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-xs text-stone-500">이번 달 칸칸이 되찾은 매출</p>
            <p className="text-2xl font-bold tracking-tight tabular-nums">
              {won(dash.recovered.net)}
              <span className="ml-1 text-xs font-medium text-stone-500">원 · 이용 완료 {dash.recovered.count}건</span>
            </p>
            <p className="mt-1 text-xs text-stone-600">
              새 손님으로 다시 채운 예약 매출 − 당김 할인(예약을 옮긴 것은 0원)
              {dash.recovered.pendingCount > 0 && <> · 이용 전 {dash.recovered.pendingCount}건(예정 {won(dash.recovered.pendingRevenue)}원)</>}
            </p>
          </div>
          <div className="text-xs text-stone-600">
            <p>
              Basic 월 {won(PLANS[0].monthly!)}원 대비 <b className="text-stone-900 tabular-nums">{Math.round((dash.recovered.net / PLANS[0].monthly!) * 100)}%</b>
            </p>
            <p>본전까지 회수 {breakEven(PLANS[0].monthly!, v.hourlyPrice)}건(1시간 {won(v.hourlyPrice)}원 기준)</p>
            <Link href="/owner/flow?ch=settle" className="inline-flex min-h-9 items-center font-semibold text-teal-800 underline">요금제 비교 보기</Link>
          </div>
        </div>
      </section>

      <section className="mt-6">
        <SectionTitle
          aside={
            <span className="flex flex-wrap justify-end gap-1.5">
              <Badge tone="booked">예약</Badge>
              <Badge tone="pending">재확인 대기</Badge>
              <Badge tone="checked">체크인</Badge>
              <Badge tone="noshow">노쇼</Badge>
              <Badge tone="vacancy">공실 처리 중</Badge>
              <Badge tone="deal">타임딜</Badge>
            </span>
          }
        >
          오늘 {v.resourceLabel}별 타임라인
        </SectionTitle>
        <div className="relative overflow-x-auto rounded-xl border border-stone-200 bg-white">
          <div className="min-w-[760px] p-3">
            <div className="relative ml-24 h-5 text-[10px] text-stone-400" aria-hidden>
              {hours.map((h) => (
                <span key={h} className="absolute -translate-x-1/2 font-mono" style={{ left: `${pos(dash.day + h * HOUR)}%` }}>
                  {h}
                </span>
              ))}
            </div>
            {dash.timeline.map((row) => (
              <div key={row.resource.id} className="flex items-center border-t border-stone-100 py-1.5">
                <div className="w-24 shrink-0 pr-2 text-xs font-semibold text-stone-700">
                  {row.resource.name}
                  {row.resource.capacity ? <span className="block font-normal text-stone-400">최대 {row.resource.capacity}명</span> : null}
                </div>
                <div className="relative h-12 flex-1 rounded bg-stone-50">
                  {hours.slice(1, -1).map((h) => (
                    <span key={h} className="absolute top-0 h-full border-l border-stone-200/70" style={{ left: `${pos(dash.day + h * HOUR)}%` }} aria-hidden />
                  ))}
                  {now >= dayStart && now <= dayStart + span && (
                    <span className="absolute top-0 z-10 h-full border-l-2 border-teal-600" style={{ left: `${pos(now)}%` }} aria-hidden />
                  )}
                  {row.items.map((it) => {
                    const left = pos(it.startAt);
                    const style = { left: `${left}%`, width: `${Math.max(0, pos(it.endAt) - left)}%` };
                    if (it.kind === 'vacancy') {
                      const deal = it.stage === 'TIMEDEAL';
                      return (
                        <div
                          key={`v${it.id}`}
                          style={style}
                          title={`공실 · ${REASON_LABEL[it.reason]} · ${STAGE_LABEL[it.stage]}`}
                          className={`absolute top-1 bottom-1 overflow-hidden rounded px-1.5 py-0.5 text-[10px] leading-tight ${TONE[deal ? 'deal' : 'vacancy']}`}
                        >
                          <b className="block truncate">{deal ? '타임딜' : STAGE_LABEL[it.stage]}</b>
                          <span className="block truncate">{REASON_LABEL[it.reason]}</span>
                        </div>
                      );
                    }
                    if (it.status === 'CANCELLED') return null;
                    const extra = [it.statusLabel, it.menu, it.partySize ? `${it.partySize}명` : null, it.discountPct > 0 ? `${it.discountPct}% 할인` : null].filter(Boolean).join(' · ');
                    return (
                      <div
                        key={`r${it.id}`}
                        style={style}
                        title={`${it.label} ${fmtTime(it.startAt)}~${fmtEnd(it.endAt)} ${extra}`}
                        className={`absolute top-1 bottom-1 overflow-hidden rounded px-1.5 py-0.5 text-[10px] leading-tight ${TONE[statusTone(it.status, it.statusLabel)]}`}
                      >
                        <b className="block truncate">{it.label}</b>
                        <span className="block truncate">{extra}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <section>
          <SectionTitle aside={`${dash.openVacancies.length}건`}>공실 현황</SectionTitle>
          {dash.openVacancies.length === 0 ? (
            <Empty>지금 비어 있는 칸이 없어요.</Empty>
          ) : (
            <ul className="divide-y divide-stone-100 rounded-xl border border-stone-200 bg-white text-sm">
              {dash.openVacancies.map((x) => {
                const offer = dash.pendingOffers.find((o) => o.vacancyId === x.id);
                return (
                  <li key={x.id} className="flex flex-wrap items-center gap-2 px-3 py-2.5">
                    <span className="font-semibold">{x.resourceName}</span>
                    <span className="tabular-nums text-stone-600">
                      {fmtDate(x.startAt)} {fmtTime(Math.max(x.startAt, now))}~{fmtEnd(x.endAt)}
                    </span>
                    <Badge tone="muted">{REASON_LABEL[x.reason]}</Badge>
                    <Badge tone={x.stage === 'TIMEDEAL' ? 'deal' : 'vacancy'}>{STAGE_LABEL[x.stage]}</Badge>
                    {offer && <span className="text-xs text-stone-500">→ {offer.label} 응답 대기</span>}
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section>
          <SectionTitle aside={`${dash.pendingOffers.length}건`}>진행 중인 제안</SectionTitle>
          {dash.pendingOffers.length === 0 ? (
            <Empty>응답을 기다리는 제안이 없어요.</Empty>
          ) : (
            <ul className="divide-y divide-stone-100 rounded-xl border border-stone-200 bg-white text-sm">
              {dash.pendingOffers.map((o) => (
                <li key={o.id} className="flex flex-wrap items-center gap-2 px-3 py-2.5">
                  <Badge tone={o.kind === 'PULL' ? 'accent' : 'pending'}>{o.kind === 'PULL' ? `당김 ${o.discountPct}%` : STAGE_LABEL[o.vacancy.stage]}</Badge>
                  <span className="font-semibold">{o.label}</span>
                  <span className="text-stone-600">
                    {o.resourceName} {fmtTime(o.vacancy.startAt)}~
                  </span>
                  <span className="ml-auto text-xs tabular-nums text-stone-500">{fmtTime(o.expiresAt)}까지</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section>
          <SectionTitle aside="당김을 수락한 예약">현장 할인 적용 대상</SectionTitle>
          {dash.discountTargets.length === 0 ? (
            <Empty>할인 대상 예약이 없어요. (현재 당김 할인율 {store.settings.pullDiscountPct}%)</Empty>
          ) : (
            <ul className="divide-y divide-stone-100 rounded-xl border border-stone-200 bg-white text-sm">
              {dash.discountTargets.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center gap-2 px-3 py-2.5">
                  <Badge tone="accent">{r.discountPct}% 할인</Badge>
                  <span className="font-semibold">{r.label}</span>
                  <span className="text-stone-600">
                    {r.resourceName} {fmtTime(r.startAt)}~{fmtEnd(r.endAt)}
                  </span>
                  <ActionForm action={ownerDiscountAction} className="ml-auto flex items-center gap-2" compact toast>
                    <input type="hidden" name="reservationId" value={r.id} />
                    {r.discountApplied && <Badge tone="checked">적용 완료</Badge>}
                    <Submit variant="ghost">{r.discountApplied ? '되돌리기' : '적용 완료 체크'}</Submit>
                  </ActionForm>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section>
          <SectionTitle aside={`${store.settings.noShowLimit}회 이상이면 예약 제한`}>노쇼 고객</SectionTitle>
          {dash.noShowCustomers.length === 0 ? (
            <Empty>노쇼 이력이 있는 고객이 없어요.</Empty>
          ) : (
            <ul className="divide-y divide-stone-100 rounded-xl border border-stone-200 bg-white text-sm">
              {dash.noShowCustomers.map((c) => (
                <li key={c.id} className="flex flex-wrap items-center gap-2 px-3 py-2.5">
                  <span className="font-semibold">{customerLabel(c.name, c.phone)}</span>
                  <Badge tone="noshow">노쇼 {c.noShowCount}회</Badge>
                  {c.noShowCount >= store.settings.noShowLimit && <Badge tone="muted">예약 제한</Badge>}
                  <span className="ml-auto text-xs text-stone-500">{c.lastNoShow ? `최근 ${fmtDateTime(c.lastNoShow)}` : '이전 이력'}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section className="mt-6">
        <SectionTitle aside="수동 체크인 · 노쇼 판정 취소">오늘 예약</SectionTitle>
        {todayRows.length === 0 ? (
          <Empty>오늘 예약이 없어요.</Empty>
        ) : (
          <div className="relative overflow-x-auto rounded-xl border border-stone-200 bg-white">
            <table className="w-full min-w-[640px] text-sm">
              <thead className="text-left text-xs text-stone-500">
                <tr>
                  <th className="px-3 py-2 font-semibold">시간</th>
                  <th className="px-3 py-2 font-semibold">{v.resourceLabel}</th>
                  <th className="px-3 py-2 font-semibold">고객</th>
                  <th className="px-3 py-2 font-semibold">상태</th>
                  <th className="px-3 py-2"><span className="sr-only">처리</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {todayRows.map((r) => (
                  <tr key={r.id}>
                    <td className="px-3 py-2 tabular-nums">
                      {fmtTime(r.startAt)}~{fmtEnd(r.endAt)}
                    </td>
                    <td className="px-3 py-2">{r.resourceName}</td>
                    <td className="px-3 py-2">
                      {r.label}
                      <span className="ml-1 text-xs text-stone-500">
                        {[r.menu, r.partySize ? `${r.partySize}명` : null, r.source === 'PULL' && r.movedFromStart ? `${fmtTime(r.movedFromStart)}에서 당김` : null]
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                    </td>
                    <td className="px-3 py-2">
                      <Badge tone={statusTone(r.status, r.statusLabel)}>{r.statusLabel}</Badge>
                    </td>
                    <td className="px-3 py-2 text-right">
                      {r.status === 'CONFIRMED' && (
                        <ActionForm action={ownerCheckinAction} compact toast>
                          <input type="hidden" name="reservationId" value={r.id} />
                          <Submit variant="ghost">수동 체크인</Submit>
                        </ActionForm>
                      )}
                      {r.status === 'NO_SHOW' && (
                        <ActionForm action={ownerRevokeNoShowAction} compact toast>
                          <input type="hidden" name="reservationId" value={r.id} />
                          <Submit variant="ghost">노쇼 판정 취소</Submit>
                        </ActionForm>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="mt-6">
        <SectionTitle>공실 처리 기록</SectionTitle>
        {dash.log.length === 0 ? (
          <Empty>아직 기록이 없어요.</Empty>
        ) : (
          <ol className="rounded-xl border border-stone-200 bg-white px-3 py-2 text-xs leading-6 text-stone-700">
            {dash.log.map((l, i) => (
              <li key={i}>
                <span className="font-mono text-stone-400">{fmtTime(l.at)}</span> {l.text}
              </li>
            ))}
          </ol>
        )}
      </section>
    </main>
  );
}
