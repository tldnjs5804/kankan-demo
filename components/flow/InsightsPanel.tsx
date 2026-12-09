'use client';
// 데이터 기반 운영 최적화 패널: 매장 이력(이 데모에선 가상 24주)에서 계산한 패턴과 추천을 보여 주고,
// 설정에 바로 넣을 수 있는 추천은 "데모 매장에 적용" 버튼으로 실제 연습실 설정을 바꾼다.
// 차트 규칙: 한 차트 한 측정값, 추천 막대만 강조색(나머지 회색), 순차 색은 한 색상 밝음→어두움, 모든 차트에 표 보기.
import { BarChart3, CheckCircle2, Clock3, Flame, ListOrdered, MessageSquareText, Percent, RotateCcw, Table2, Tag, Users, Zap } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { applyInsightAction } from '@/app/actions';
import { ActionForm, Submit } from '@/components/ActionForm';
import type { HeatCell, Insights, ReconfirmTiming, TimeBand } from '@/lib/engine/insights';
import type { Settings } from '@/lib/engine/types';

export type InsightKey = 'loss' | 'reconfirm' | 'offerWindow' | 'waitOrder' | 'pullDiscount' | 'timedeal';
/** 자동 재생 때 차례로 강조하는 카드 순서 */
export const INSIGHT_FRAMES: { key: InsightKey; label: string }[] = [
  { key: 'loss', label: '취소·노쇼가 몰리는 시간' },
  { key: 'reconfirm', label: '재확인 문자 시점' },
  { key: 'offerWindow', label: '제안 대기시간' },
  { key: 'waitOrder', label: '대기 제안 순서' },
  { key: 'pullDiscount', label: '당김 할인율' },
  { key: 'timedeal', label: '타임딜 할인 전략' },
];

export type InsightDefaults = Pick<Settings, 'reconfirmDayBeforeHour' | 'reconfirmHoursBefore' | 'offerMinutes' | 'pullDiscountPct'>;

/** 적용에 성공하면 화면이 다시 그려지며 이 폼이 사라지므로(추천 → '지금 설정이 추천값'), 결과를 받는 즉시 알린다. 실패는 폼 안에 그대로 보인다. */
const applyAndNotify: typeof applyInsightAction = async (prev, f) => {
  const r = await applyInsightAction(prev, f);
  if (r.ok) toast.success(r.message);
  return r;
};

const pct = (r: number) => `${Math.round(r * 100)}%`;
const won = (n: number) => `${n.toLocaleString('ko-KR')}원`;
const WD = ['월', '화', '수', '목', '금', '토', '일'];
const BAND: Record<TimeBand, string> = { WEEKDAY_DAY: '평일 낮', WEEKDAY_EVENING: '평일 저녁', WEEKEND: '주말' };
const timingLabel = (t: ReconfirmTiming) => (t.kind === 'DAY_BEFORE' ? `전날 ${t.hour}시` : `당일 ${t.hoursBefore}시간 전`);
/** 순차 색: 주황 한 색상, 밝음 → 어두움 */
const LO = '#fff7ed', HI = '#c2410c';
const HATCH = 'bg-[repeating-linear-gradient(135deg,#f5f5f4_0_3px,#e7e5e4_3px_5px)]';

export function InsightsPanel({ ins, storeSlug, defaults, focus }: { ins: Insights; storeSlug: string; defaults: InsightDefaults; focus: InsightKey | null }) {
  const k = ins.kpis;
  const s = ins.settings;
  const keys = Object.keys(defaults) as (keyof InsightDefaults)[];
  const changedFromDefault = keys.some((key) => s[key] !== defaults[key]);
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="max-w-3xl text-sm text-pretty text-stone-600">
          <b className="text-stone-900">가상 매장 이력 {ins.period.weeks}주</b>(예약 {k.reservations.toLocaleString('ko-KR')}건 · 공실 {k.vacancies}건)로 계산한 예시예요.
          학습 모델이 아니라 <b className="text-stone-900">표본이 충분한 구간끼리 비교해 더 나은 값을 고르는 통계 규칙</b>이고, 이력이 쌓일수록 매주 다시 계산해요.
        </p>
        {changedFromDefault && (
          <ActionForm action={applyAndNotify} compact>
            <input type="hidden" name="store" value={storeSlug} />
            <input type="hidden" name="label" value="기본값으로 되돌리기" />
            {keys.map((key) => (
              <input key={key} type="hidden" name={key} value={defaults[key]} />
            ))}
            <Submit variant="ghost">
              <RotateCcw className="size-3.5" aria-hidden />
              데모 매장 기본값으로
            </Submit>
          </ActionForm>
        )}
      </div>

      <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6" aria-label={`${ins.period.weeks}주 요약`}>
        <Stat label="취소율" value={pct(k.cancelRate)} />
        <Stat label="노쇼율" value={pct(k.noShowRate)} />
        <Stat label="재확인 응답률" value={pct(k.reconfirmResponseRate)} />
        <Stat label="제안 수락률" value={pct(k.offerAcceptRate)} />
        <Stat label="공실 다시 채움" value={pct(k.fillRate)} />
        <Stat label="수락까지(중앙값)" value={`${k.medianAcceptMin}분`} />
      </ul>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <LossCard ins={ins} active={focus === 'loss'} />
        <ReconfirmCard ins={ins} storeSlug={storeSlug} active={focus === 'reconfirm'} />
        <OfferWindowCard ins={ins} storeSlug={storeSlug} active={focus === 'offerWindow'} />
        <WaitOrderCard ins={ins} active={focus === 'waitOrder'} />
        <PullCard ins={ins} storeSlug={storeSlug} active={focus === 'pullDiscount'} />
        <TimedealCard ins={ins} active={focus === 'timedeal'} />
      </div>
    </div>
  );
}

// ───────────── 카드 ─────────────

function LossCard({ ins, active }: { ins: Insights; active: boolean }) {
  const [hover, setHover] = useState<HeatCell | null>(null);
  const hours = [...new Set(ins.heatmap.map((c) => c.hour))].sort((a, b) => a - b);
  const ok = (c: HeatCell) => c.total >= 15;
  const max = Math.max(0.01, ...ins.heatmap.filter(ok).map((c) => c.rate));
  const hot = new Set(ins.hotspots.map((c) => `${c.weekday}-${c.hour}`));
  const cell = (w: number, h: number) => ins.heatmap.find((c) => c.weekday === w && c.hour === h);
  const read = hover ?? ins.hotspots[0];
  return (
    <Card
      id="loss"
      active={active}
      Icon={Flame}
      title="요일 × 시간대 취소·노쇼율"
      sub="어느 칸에서 매출이 새는지"
      table={
        <DataTable
          head={['요일·시간', '예약', '취소', '노쇼', '손실률']}
          rows={[...ins.heatmap].filter(ok).sort((a, b) => b.rate - a.rate).slice(0, 15).map((c) => [`${WD[c.weekday]} ${c.hour}시`, c.total, c.cancelled, c.noShow, pct(c.rate)])}
          note="표본 15건 이상 칸 중 손실률 상위 15개"
        />
      }
    >
      <p className="min-h-5 text-xs text-stone-600 tabular-nums" aria-live="polite">
        {read && (
          <>
            <b className="text-stone-900">{WD[read.weekday]} {read.hour}시</b> · 예약 {read.total}건 중 취소 {read.cancelled} · 노쇼 {read.noShow} → 손실률{' '}
            <b className="text-stone-900">{pct(read.rate)}</b>
            {!ok(read) && ' (표본 부족)'}
          </>
        )}
      </p>
      <div className="mt-2 overflow-x-auto" onPointerLeave={() => setHover(null)}>
        <div className="grid min-w-[22rem] gap-[2px]" style={{ gridTemplateColumns: `1.5rem repeat(${hours.length}, minmax(0, 1fr))` }} aria-hidden>
          <span />
          {hours.map((h) => (
            <span key={h} className="text-center text-[10px] text-stone-500 tabular-nums">{h % 2 === 0 ? h : ''}</span>
          ))}
          {WD.map((d, w) => (
            <Row key={d} label={d}>
              {hours.map((h) => {
                const c = cell(w, h);
                const t = c && ok(c) ? c.rate / max : null;
                return (
                  <span
                    key={h}
                    onPointerEnter={() => c && setHover(c)}
                    className={`aspect-[4/3] rounded-[3px] ${hot.has(`${w}-${h}`) ? 'ring-2 ring-stone-900 ring-inset' : ''} ${t === null ? HATCH : ''}`}
                    style={t === null ? undefined : { background: `color-mix(in oklch, ${HI} ${Math.round(t * 100)}%, ${LO})` }}
                  />
                );
              })}
            </Row>
          ))}
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-[11px] text-stone-600">
        <span className="flex items-center gap-1.5 tabular-nums">
          0%
          <span className="h-2 w-24 rounded-full" style={{ background: `linear-gradient(90deg, ${LO}, ${HI})` }} aria-hidden />
          {pct(max)}
        </span>
        <span className="flex items-center gap-1"><span className="size-2.5 rounded-[3px] ring-2 ring-stone-900 ring-inset" aria-hidden />손실 상위 5칸</span>
        <span className="flex items-center gap-1"><span className={`size-2.5 rounded-[3px] ${HATCH}`} aria-hidden />표본 부족</span>
      </div>
      <Rec kind="insight">
        손실이 몰리는 칸: {ins.hotspots.slice(0, 3).map((c) => `${WD[c.weekday]} ${c.hour}시(${pct(c.rate)})`).join(' · ')}. 아래 추천(재확인 시점·대기시간·당김·타임딜)이 이 칸들에서 가장 크게 작동해요.
      </Rec>
    </Card>
  );
}

function ReconfirmCard({ ins, storeSlug, active }: { ins: Insights; storeSlug: string; active: boolean }) {
  const { stats, rec } = ins.reconfirm;
  const s = ins.settings;
  const groups: { title: string; kind: ReconfirmTiming['kind'] }[] = [
    { title: '전날 저녁 문자', kind: 'DAY_BEFORE' },
    { title: '당일 문자', kind: 'SAME_DAY' },
  ];
  const isCurrent = (t: ReconfirmTiming) => (t.kind === 'DAY_BEFORE' ? t.hour === s.reconfirmDayBeforeHour : t.hoursBefore === s.reconfirmHoursBefore);
  const isPick = (t: ReconfirmTiming) => (t.kind === 'DAY_BEFORE' ? t.hour === rec.suggested.dayBeforeHour : t.hoursBefore === rec.suggested.hoursBefore);
  const invalid = (t: ReconfirmTiming) => t.kind === 'SAME_DAY' && t.hoursBefore * 60 <= s.reconfirmDeadlineMinutes;
  return (
    <Card
      id="reconfirm"
      active={active}
      Icon={MessageSquareText}
      title="재확인 문자 시점별 응답률"
      sub="언제 보내야 손님이 답할까"
      table={<DataTable head={['시점', '발송', '응답', '응답률']} rows={stats.map((x) => [timingLabel(x.timing), x.sent, x.responded, pct(x.rate)])} />}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        {groups.map((g) => (
          <div key={g.kind}>
            <p className="mb-1.5 text-xs font-semibold text-stone-700">{g.title}</p>
            <ul className="grid gap-1.5">
              {stats.filter((x) => x.timing.kind === g.kind).map((x) => (
                <HBar
                  key={timingLabel(x.timing)}
                  label={timingLabel(x.timing).replace(/^(전날|당일) /, '')}
                  value={x.rate}
                  text={pct(x.rate)}
                  tone={invalid(x.timing) ? 'invalid' : isPick(x.timing) ? 'pick' : 'muted'}
                  tag={isCurrent(x.timing) ? '지금' : invalid(x.timing) ? '불가' : isPick(x.timing) ? '추천' : undefined}
                  title={`${timingLabel(x.timing)} · ${x.sent}건 발송, ${x.responded}건 응답`}
                />
              ))}
            </ul>
          </div>
        ))}
      </div>
      <p className="mt-2 text-[11px] text-pretty text-stone-500">당일 1시간 전은 응답률이 높아도 무응답 자동 취소 마감({s.reconfirmDeadlineMinutes}분 전)보다 늦어 쓸 수 없어요.</p>
      {rec.changed && rec.patch ? (
        <Rec kind="apply">
          <span>
            전날 {s.reconfirmDayBeforeHour}시 → <b>{rec.suggested.dayBeforeHour}시</b> ({pct(rec.before.dayBefore ?? 0)} → {pct(rec.after.dayBefore ?? 0)}) · 당일 {s.reconfirmHoursBefore}시간 전 →{' '}
            <b>{rec.suggested.hoursBefore}시간 전</b> ({pct(rec.before.sameDay ?? 0)} → {pct(rec.after.sameDay ?? 0)})
          </span>
          <Apply storeSlug={storeSlug} label="재확인 문자 시점" patch={rec.patch} />
        </Rec>
      ) : (
        <Rec kind="ok">지금 설정(전날 {s.reconfirmDayBeforeHour}시 · 당일 {s.reconfirmHoursBefore}시간 전)이 응답률이 가장 높은 시점이에요.</Rec>
      )}
    </Card>
  );
}

function OfferWindowCard({ ins, storeSlug, active }: { ins: Insights; storeSlug: string; active: boolean }) {
  const l = ins.offerLatency;
  const w = ins.offerWindow;
  const cur = ins.settings.offerMinutes;
  const lastMin = l.cdf.at(-1)?.minute ?? 0;
  const maxX = Math.max(cur, lastMin, 1);
  const [hx, setHx] = useState<number | null>(null);
  const share = (m: number) => (m <= 0 ? 0 : (l.cdf.find((c) => c.minute === m)?.share ?? (m > lastMin ? 1 : 0)));
  const W = 320, H = 150, L = 34, R = 12, T = 14, B = 24;
  const x = (m: number) => L + (m / maxX) * (W - L - R);
  const y = (v: number) => T + (1 - v) * (H - T - B);
  const pts = [{ minute: 0, share: 0 }, ...l.cdf, ...(maxX > lastMin ? [{ minute: maxX, share: 1 }] : [])];
  const readM = hx ?? w.suggested;
  return (
    <Card
      id="offerWindow"
      active={active}
      Icon={Clock3}
      title="자리 안내 문자 → 수락까지 걸린 시간"
      sub={`수락 ${l.accepted}건의 누적 분포`}
      table={<DataTable head={['몇 분 안에', '수락 완료 비율']} rows={l.cdf.map((c) => [`${c.minute}분`, pct(c.share)])} />}
    >
      <p className="min-h-5 text-xs text-stone-600 tabular-nums" aria-live="polite">
        <b className="text-stone-900">{readM}분</b> 안에 수락의 <b className="text-stone-900">{pct(share(readM))}</b>가 끝났어요
      </p>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="mx-auto mt-1 w-full max-w-[28rem] touch-none"
        role="img"
        aria-label={`수락의 ${pct(w.coverage)}가 ${w.suggested}분 안에 끝남. 지금 대기시간 ${cur}분`}
        onPointerMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          const m = Math.round((((e.clientX - r.left) / r.width) * W - L) / ((W - L - R) / maxX));
          setHx(Math.max(1, Math.min(maxX, m)));
        }}
        onPointerLeave={() => setHx(null)}
      >
        {[0, 0.5, 1].map((v) => (
          <g key={v}>
            <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke="#e7e5e4" strokeWidth={1} />
            <text x={L - 6} y={y(v) + 3} textAnchor="end" fontSize={9} fill="#78716c">{v * 100}%</text>
          </g>
        ))}
        {Array.from({ length: maxX + 1 }, (_, m) => m).filter((m) => m % 3 === 0 || m === maxX).map((m) => (
          <text key={m} x={x(m)} y={H - 8} textAnchor="middle" fontSize={9} fill="#78716c">{m}분</text>
        ))}
        <line x1={x(cur)} x2={x(cur)} y1={T} y2={H - B} stroke="#a8a29e" strokeWidth={1.5} strokeDasharray="3 3" />
        <text x={x(cur) - 4} y={T - 3} textAnchor="end" fontSize={9} fontWeight={600} fill="#57534e">지금 {cur}분</text>
        <line x1={x(w.suggested)} x2={x(w.suggested)} y1={T} y2={H - B} stroke="#0f766e" strokeWidth={1.5} />
        <polyline points={pts.map((p) => `${x(p.minute)},${y(p.share)}`).join(' ')} fill="none" stroke="#0f766e" strokeWidth={2} strokeLinejoin="round" />
        {hx !== null && <line x1={x(hx)} x2={x(hx)} y1={T} y2={H - B} stroke="#44403c" strokeWidth={1} opacity={0.35} />}
        {hx !== null && <circle cx={x(hx)} cy={y(share(hx))} r={3.5} fill="#44403c" />}
        <circle cx={x(w.suggested)} cy={y(w.coverage)} r={4.5} fill="#0f766e" stroke="#fff" strokeWidth={2} />
        <text x={x(w.suggested) + 7} y={y(w.coverage) + 14} fontSize={10} fontWeight={600} fill="#292524">추천 {w.suggested}분 · {pct(w.coverage)}</text>
      </svg>
      {w.changed && w.patch ? (
        <Rec kind="apply">
          <span>
            제안 대기시간 {cur}분 → <b>{w.suggested}분</b>. 수락의 {pct(w.coverage)}는 그 안에 끝나고, 답이 없으면 다음 손님 안내가 <b>{w.fasterBy}분</b> 빨라져요.
          </span>
          <Apply storeSlug={storeSlug} label="제안 대기시간" patch={w.patch} />
        </Rec>
      ) : (
        <Rec kind="ok">지금 대기시간 {cur}분이 적정해요(수락의 {pct(w.coverage)}가 그 안에 끝남).</Rec>
      )}
    </Card>
  );
}

function WaitOrderCard({ ins, active }: { ins: Insights; active: boolean }) {
  const wo = ins.waitOrder;
  const top = ins.customers.top.slice(0, 3);
  const watch = ins.customers.watch.slice(0, 3);
  return (
    <Card
      id="waitOrder"
      active={active}
      Icon={ListOrdered}
      title="고객 반응률에 따른 대기 제안 순서"
      sub={`대기자 2명 이상이던 공실 ${wo.vacancies}건 · 첫 제안 수락 기대치`}
      table={
        <DataTable
          head={['손님', '방문', '노쇼', '제안 수락', '점수']}
          rows={[...ins.customers.top, ...ins.customers.watch].map((c) => [`${c.name}(${c.phoneTail})`, c.visits, c.noShows, `${c.accepted}/${c.offers}`, c.score.toFixed(2)])}
          note="점수 = (이행률 + 제안 응답률) ÷ 2. 이력이 적은 손님은 0.5 쪽으로 보정"
        />
      }
    >
      <ul className="grid gap-1.5">
        <HBar label="등록한 순서" value={wo.byRegistration} text={pct(wo.byRegistration)} tone="muted" tag="지금" />
        <HBar label="고객 점수 순서" value={wo.byScore} text={pct(wo.byScore)} tone="pick" tag="추천" />
      </ul>
      <div className="mt-3 grid gap-3 text-xs sm:grid-cols-2">
        <CustomerList title="먼저 제안할 단골" Icon={Users} rows={top.map((c) => [`${c.name}(${c.phoneTail})`, `방문 ${c.visits} · 수락 ${c.accepted}/${c.offers}`])} />
        <CustomerList title="노쇼가 잦은 손님은 뒤로" Icon={Flame} rows={watch.map((c) => [`${c.name}(${c.phoneTail})`, `노쇼 ${c.noShows} · 방문 ${c.visits}`])} />
      </div>
      <Rec kind="insight">
        등록 순서 대신 점수 순서로 먼저 제안하면 첫 제안 수락 기대치가 {pct(wo.byRegistration)} → <b>{pct(wo.byScore)}</b>. (순서 전략 제안 · 데모 엔진은 아직 등록 순서로 보내요)
      </Rec>
    </Card>
  );
}

function PullCard({ ins, storeSlug, active }: { ins: Insights; storeSlug: string; active: boolean }) {
  const { stats, rec } = ins.pull;
  const cur = ins.settings.pullDiscountPct;
  const max = Math.max(1, ...stats.map((x) => x.expectedPerOffer));
  const perOffer = (p: number) => stats.find((x) => x.pct === p)?.expectedPerOffer ?? 0;
  return (
    <Card
      id="pullDiscount"
      active={active}
      Icon={Percent}
      title="당김 할인율별 기대 회수액"
      sub="제안 1건당 = 수락률 × 1시간 요금 × (1 − 할인)"
      table={<DataTable head={['할인', '제안', '수락', '수락률', '1건당 기대 회수']} rows={stats.map((x) => [`${x.pct}%`, x.offers, x.accepted, pct(x.rate), won(x.expectedPerOffer)])} />}
    >
      <ul className="grid gap-1.5">
        {stats.map((x) => (
          <HBar
            key={x.pct}
            label={`${x.pct}% 할인`}
            value={x.expectedPerOffer / max}
            text={`${won(x.expectedPerOffer)} · 수락 ${pct(x.rate)}`}
            tone={x.pct === rec.suggested ? 'pick' : 'muted'}
            tag={x.pct === cur ? '지금' : x.pct === rec.suggested ? '추천' : undefined}
            title={`${x.pct}% 할인 · 제안 ${x.offers}건 중 ${x.accepted}건 수락`}
          />
        ))}
      </ul>
      <p className="mt-2 text-[11px] text-pretty text-stone-500">할인이 클수록 수락은 늘지만 받는 돈이 줄어요. 기대 회수액이 가장 큰 지점을 골라요(표본 10건 이상).</p>
      {rec.changed && rec.patch ? (
        <Rec kind="apply">
          <span>
            당김 할인 {cur}% → <b>{rec.suggested}%</b>: 제안 1건당 {won(perOffer(cur))} → <b>{won(perOffer(rec.suggested))}</b> (수락률 {pct(rec.before ?? 0)} → {pct(rec.after ?? 0)})
          </span>
          <Apply storeSlug={storeSlug} label="당김 할인율" patch={rec.patch} />
        </Rec>
      ) : (
        <Rec kind="ok">지금 할인율 {cur}%가 기대 회수액이 가장 커요.</Rec>
      )}
    </Card>
  );
}

function TimedealCard({ ins, active }: { ins: Insights; active: boolean }) {
  return (
    <Card
      id="timedeal"
      active={active}
      Icon={Zap}
      title="공실 재판매(타임딜) 할인 전략"
      sub="할인율별 기대 매출 = 판매율 × (1 − 할인)"
      table={
        <DataTable
          head={['시간대', '할인', '공개', '판매', '판매율', '기대 매출']}
          rows={ins.timedeal.flatMap((b) => b.rows.map((r) => [BAND[b.band], `${r.pct}%`, r.n, r.sold, pct(r.rate), pct(r.expected)]))}
          note="기대 매출은 정가 대비 비율. 평일 저녁 = 18시 이후"
        />
      }
    >
      <div className="grid gap-4 sm:grid-cols-3">
        {ins.timedeal.map((b) => {
          const max = Math.max(0.01, ...b.rows.map((r) => r.expected));
          return (
            <div key={b.band}>
              <p className="mb-1.5 text-xs font-semibold text-stone-700">{BAND[b.band]}</p>
              <ul className="grid gap-1.5">
                {b.rows.map((r) => (
                  <HBar
                    key={r.pct}
                    compact
                    label={`${r.pct}%`}
                    value={r.expected / max}
                    text={pct(r.expected)}
                    tone={r.pct === b.best ? 'pick' : r.n < 10 ? 'invalid' : 'muted'}
                    title={`${BAND[b.band]} ${r.pct}% 할인 · ${r.n}건 중 ${r.sold}건 판매`}
                  />
                ))}
              </ul>
            </div>
          );
        })}
      </div>
      <Rec kind="insight">
        추천 할인: {ins.timedeal.map((b) => `${BAND[b.band]} ${b.best === null ? '표본 부족' : b.best === 0 ? '할인 없이' : `${b.best}%`}`).join(' · ')}. 주말은 할인 없이도 팔리고, 평일 낮은 할인을 줘야 팔려요.
      </Rec>
    </Card>
  );
}

// ───────────── 조각 ─────────────

function Card({ id, active, Icon, title, sub, table, children }: { id: InsightKey; active: boolean; Icon: typeof Flame; title: string; sub: string; table: ReactNode; children: ReactNode }) {
  const [asTable, setAsTable] = useState(false);
  return (
    <section
      id={`insight-${id}`}
      aria-label={title}
      className={`scroll-mt-44 rounded-[20px] bg-white p-4 transition-[box-shadow] duration-300 ${
        active ? 'shadow-[0_0_0_3px_rgba(13,148,136,0.5),0_12px_32px_-16px_rgba(13,148,136,0.45)]' : 'shadow-[0_1px_2px_rgba(28,25,23,0.05),0_8px_24px_-16px_rgba(28,25,23,0.18)] ring-1 ring-stone-200/70'
      }`}
    >
      <header className="mb-3 flex items-start gap-2.5">
        <span className={`grid size-8 shrink-0 place-items-center rounded-xl transition-colors duration-300 ${active ? 'bg-teal-700 text-white' : 'bg-stone-100 text-stone-600'}`}>
          <Icon className="size-4" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-bold tracking-tight">{title}</h3>
          <p className="text-xs text-stone-500">{sub}</p>
        </div>
        <button
          type="button"
          onClick={() => setAsTable((v) => !v)}
          aria-pressed={asTable}
          aria-label={`${title} ${asTable ? '차트로 보기' : '표로 보기'}`}
          className="inline-flex min-h-9 shrink-0 items-center gap-1 rounded-lg px-2 text-xs font-semibold text-stone-600 transition-colors hover:bg-stone-100"
        >
          {asTable ? <BarChart3 className="size-3.5" aria-hidden /> : <Table2 className="size-3.5" aria-hidden />}
          {asTable ? '차트' : '표'}
        </button>
      </header>
      {asTable ? table : children}
    </section>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <span className="flex items-center text-[10px] font-semibold text-stone-600">{label}</span>
      {children}
    </>
  );
}

const BAR_TONE = {
  pick: 'bg-teal-600',
  muted: 'bg-stone-300',
  invalid: `${HATCH} ring-1 ring-stone-300 ring-inset`,
} as const;

function HBar({ label, value, text, tone, tag, title, compact }: { label: string; value: number; text: string; tone: keyof typeof BAR_TONE; tag?: string; title?: string; compact?: boolean }) {
  return (
    <li className={`grid items-center gap-2 text-xs ${compact ? 'grid-cols-[2.25rem_minmax(0,1fr)]' : 'grid-cols-[7rem_minmax(0,1fr)]'}`} title={title}>
      <span className="flex min-w-0 items-center gap-1 text-stone-700">
        <span className="truncate">{label}</span>
        {tag && (
          <span className={`shrink-0 rounded px-1 py-px text-[10px] font-bold ${tag === '추천' ? 'bg-teal-50 text-teal-800' : 'bg-stone-100 text-stone-600'}`}>{tag}</span>
        )}
      </span>
      <span className="flex min-w-0 items-center gap-1.5">
        <span className={`h-4 shrink-0 rounded-r-[4px] ${BAR_TONE[tone]}`} style={{ width: `${Math.max(3, value * (compact ? 55 : 66))}%` }} aria-hidden />
        <span className={`truncate tabular-nums ${tone === 'pick' ? 'font-bold text-stone-900' : 'text-stone-600'}`}>{text}</span>
      </span>
    </li>
  );
}

function CustomerList({ title, Icon, rows }: { title: string; Icon: typeof Flame; rows: [string, string][] }) {
  return (
    <div>
      <p className="mb-1 flex items-center gap-1 font-semibold text-stone-700"><Icon className="size-3.5" aria-hidden />{title}</p>
      <ul className="grid gap-1">
        {rows.map(([name, meta]) => (
          <li key={name} className="flex justify-between gap-2 rounded-lg bg-stone-50 px-2 py-1 tabular-nums">
            <span className="truncate">{name}</span>
            <span className="shrink-0 text-stone-500">{meta}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <li className="rounded-2xl bg-white px-3 py-2.5 ring-1 ring-stone-200/70">
      <p className="text-xs text-stone-500">{label}</p>
      <p className="text-lg leading-tight font-bold">{value}</p>
    </li>
  );
}

function Rec({ kind, children }: { kind: 'apply' | 'ok' | 'insight'; children: ReactNode }) {
  const Icon = kind === 'ok' ? CheckCircle2 : Tag;
  return (
    <div className={`mt-3 flex items-start gap-2 rounded-xl px-3 py-2.5 text-xs text-pretty ${kind === 'apply' ? 'bg-teal-50 text-teal-950' : 'bg-stone-50 text-stone-700'}`}>
      <Icon className={`mt-px size-4 shrink-0 ${kind === 'apply' ? 'text-teal-700' : 'text-stone-500'}`} aria-hidden />
      {kind === 'apply' ? <div className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-2">{children}</div> : <p className="min-w-0 flex-1">{children}</p>}
    </div>
  );
}

function Apply({ storeSlug, label, patch }: { storeSlug: string; label: string; patch: Partial<Settings> }) {
  return (
    <ActionForm action={applyAndNotify} compact className="shrink-0">
      <input type="hidden" name="store" value={storeSlug} />
      <input type="hidden" name="label" value={label} />
      {Object.entries(patch).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={String(v)} />
      ))}
      <Submit variant="secondary" className="min-h-9! px-3! text-xs!">데모 매장에 적용</Submit>
    </ActionForm>
  );
}

function DataTable({ head, rows, note }: { head: string[]; rows: (string | number)[][]; note?: string }) {
  return (
    <div className="max-h-72 overflow-auto rounded-xl ring-1 ring-stone-200">
      <table className="w-full text-left text-xs tabular-nums">
        <thead className="sticky top-0 bg-stone-50 text-stone-500">
          <tr>{head.map((h) => <th key={h} scope="col" className="px-2.5 py-1.5 font-semibold">{h}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-t border-stone-100">
              {r.map((c, j) => <td key={j} className="px-2.5 py-1.5">{c}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
      {note && <p className="border-t border-stone-100 px-2.5 py-1.5 text-[11px] text-stone-500">{note}</p>}
    </div>
  );
}
