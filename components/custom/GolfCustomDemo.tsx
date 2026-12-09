'use client';
// Custom 플랜 시연: 스크린골프 "타석 및 장비 배정".
// 같은 예약 요청 5건을 공통 엔진(적용 전)과 맞춤 엔진(적용 후)에 나란히 넣고 단계별로 비교한다.
// 같은 손님 블록은 layoutId로 이어져 있어 자동 재배치로 룸이 바뀌는 모습이 그대로 보인다.
import { AnimatePresence, LayoutGroup, MotionConfig, motion } from 'framer-motion';
import {
  ArrowRightLeft,
  Ban,
  Check,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  ClipboardList,
  Clock,
  Flag,
  Package,
  Pause,
  Play,
  RotateCcw,
  TriangleAlert,
  Users,
} from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { CLUB_FEE, CLUB_KINDS, CLUB_LABEL, PRICE_PER_PERSON, rentText, won, type Bay, type GolfStory, type NoteTone, type ShownBooking, type SideSnap } from '@/lib/custom/golf';

const STEP_MS = 3600;

export function GolfCustomDemo({ story }: { story: GolfStory }) {
  const [i, setI] = useState(0);
  const [playing, setPlaying] = useState(false);
  const last = story.steps.length - 1;
  const step = story.steps[i];
  const hours = useMemo(() => Array.from({ length: story.close - story.open }, (_, k) => story.open + k), [story]);

  // 마지막 단계에 닿으면 재생이 저절로 멈춘 것으로 본다
  const isPlaying = playing && i < last;
  useEffect(() => {
    if (!isPlaying) return;
    const t = setTimeout(() => setI((x) => Math.min(last, x + 1)), STEP_MS);
    return () => clearTimeout(t);
  }, [isPlaying, i, last]);

  const go = (n: number) => {
    setPlaying(false);
    setI(Math.max(0, Math.min(last, n)));
  };
  const atEnd = i === last;
  const req = step.request;
  const placedStart = req ? (step.after.bookings.find((b) => b.id === req.id)?.start ?? req.start) : 0;
  const focus: Focus = req ? { start: placedStart, asked: req.start, hours: req.hours } : null;

  return (
    <MotionConfig reducedMotion="user" transition={{ type: 'spring', damping: 30, stiffness: 260 }}>
      <RequestSheet />

      {/* 재생 컨트롤 */}
      <div className="sticky top-0 z-10 -mx-4 mt-5 border-b border-stone-200/70 bg-stone-50/90 px-4 py-3 backdrop-blur sm:top-10">
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => go(i - 1)} disabled={i === 0} className={ctl} aria-label="이전 단계">
            <ChevronLeft className="size-5" aria-hidden />
          </button>
          <button
            type="button"
            onClick={() => {
              if (atEnd) {
                setI(0);
                setPlaying(true);
              } else setPlaying(!isPlaying);
            }}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-teal-700 px-4 text-sm font-semibold text-white shadow-sm transition-[background-color,transform] duration-150 hover:bg-teal-800 active:scale-[0.97]"
          >
            {atEnd ? <RotateCcw className="size-4" aria-hidden /> : isPlaying ? <Pause className="size-4" aria-hidden /> : <Play className="size-4" aria-hidden />}
            {atEnd ? '처음부터' : isPlaying ? '일시정지' : '자동 재생'}
          </button>
          <button type="button" onClick={() => go(i + 1)} disabled={atEnd} className={ctl} aria-label="다음 단계">
            <ChevronRight className="size-5" aria-hidden />
          </button>
          <ol className="ml-1 flex min-w-0 flex-1 items-center gap-1" aria-label="단계">
            {story.steps.map((st, k) => (
              <li key={st.key} className="flex-1">
                <button
                  type="button"
                  onClick={() => go(k)}
                  aria-label={`${k + 1}단계: ${st.title}`}
                  aria-current={k === i ? 'step' : undefined}
                  className="group flex h-11 w-full items-center"
                >
                  <span className={`h-1.5 w-full rounded-full transition-colors duration-300 ${k < i ? 'bg-teal-600' : k === i ? 'bg-teal-700' : 'bg-stone-300 group-hover:bg-stone-400'}`} />
                </button>
              </li>
            ))}
          </ol>
          <span className="w-10 shrink-0 text-right text-xs font-semibold text-stone-500 tabular-nums">
            {i + 1}/{last + 1}
          </span>
        </div>
      </div>

      <p className="sr-only" aria-live="polite">
        {i + 1}단계 {step.title}. 적용 전: {step.before.note.title}. 적용 후: {step.after.note.title}.
      </p>

      {/* 지금 들어온 예약 요청 */}
      <AnimatePresence mode="wait" initial={false}>
        <motion.section
          key={step.key}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -4, transition: { duration: 0.12 } }}
          className={`${card} mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 p-4`}
        >
          <span className="grid size-11 shrink-0 place-items-center rounded-full bg-teal-700 text-white">
            {req ? <Users className="size-5" aria-hidden /> : <Flag className="size-5" aria-hidden />}
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold text-teal-700">
              {i + 1}단계{req ? ' · 문자 링크로 예약 요청' : ' · 요약'}
            </p>
            <h2 className="text-base font-bold tracking-tight">{step.title}</h2>
          </div>
          {req && (
            <ul className="flex flex-wrap gap-1.5 text-xs font-semibold" aria-label="요청 조건">
              <Chip>{req.party}인</Chip>
              <Chip tone={req.hand === 'L' ? 'violet' : 'stone'}>{req.hand === 'L' ? '좌타' : '우타'}</Chip>
              <Chip>
                {req.start}~{req.start + req.hours}시
              </Chip>
              <Chip>{rentText(req.rent)}</Chip>
              <Chip tone="muted">손님이 고른 룸: {story.bays.find((b) => b.id === req.pick)?.name}</Chip>
            </ul>
          )}
        </motion.section>
      </AnimatePresence>

      {/* 적용 전 | 적용 후 */}
      <div className="mt-4 grid items-start gap-4 lg:grid-cols-2">
        <Side kind="before" story={story} snap={step.before} hours={hours} focus={focus} />
        <Side kind="after" story={story} snap={step.after} hours={hours} focus={focus} />
      </div>

      <Compare before={step.before} after={step.after} />
    </MotionConfig>
  );
}

// ---------------------------------------------------------------------------

const card = 'rounded-[20px] bg-white shadow-[0_1px_2px_rgba(28,25,23,0.05),0_8px_24px_-16px_rgba(28,25,23,0.18)] ring-1 ring-stone-200/70';
const ctl =
  'grid size-11 shrink-0 place-items-center rounded-xl bg-white text-stone-700 ring-1 ring-stone-200 transition-[background-color,transform] duration-150 hover:bg-stone-100 active:scale-[0.97] disabled:opacity-40';

const CHIP = {
  stone: 'bg-stone-100 text-stone-800',
  violet: 'bg-violet-100 text-violet-900',
  muted: 'bg-white text-stone-500 ring-1 ring-stone-200',
} as const;

function Chip({ children, tone = 'stone' }: { children: ReactNode; tone?: keyof typeof CHIP }) {
  return <li className={`rounded-lg px-2 py-1 ${CHIP[tone]}`}>{children}</li>;
}

/** 사장님이 보낸 맞춤 요청 → 상담 → 개발 → 적용 */
function RequestSheet() {
  const flow = ['요청 접수', '상담·현장 확인', '맞춤 기능 개발', '매장 적용'];
  const features: [typeof Flag, string, string][] = [
    [Flag, '타석 조건 배정', '좌타 가능 여부·정원을 보고 가장 알맞은 룸에'],
    [Package, '대여 장비 재고 연동', '시간대별 클럽 재고를 예약과 함께 잡기'],
    [ArrowRightLeft, '시작 전 예약 자동 재배치', '새 예약이 들어갈 룸을 만들어 주기'],
    [Clock, '대안 시간 제안', '안 되면 예약 단계에서 가까운 시간을'],
  ];
  return (
    <section className={`${card} mt-4 grid overflow-hidden md:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]`} aria-label="사장님 맞춤 요청서">
      <div className="p-4 sm:p-5">
        <p className="flex items-center gap-1.5 text-xs font-semibold text-stone-500">
          <ClipboardList className="size-4" aria-hidden />
          사장님 맞춤 요청서 · 칸칸 스크린골프 판교(가상)
        </p>
        <ul className="mt-3 grid gap-2 text-sm text-pretty text-stone-700">
          <li className="rounded-xl bg-stone-50 px-3 py-2">“좌타 손님이 오면 룸을 바꿔 드려야 하는데, 좌타 되는 룸에 우타 손님이 먼저 들어가 있어요.”</li>
          <li className="rounded-xl bg-stone-50 px-3 py-2">“대형룸에 2명이 잡혀 있으면 단체 문의가 와도 못 받아요.”</li>
          <li className="rounded-xl bg-stone-50 px-3 py-2">“대여 클럽이 몇 세트 나가는지 몰라서 현장에서 모자라요.”</li>
        </ul>
        <ol className="mt-4 flex flex-wrap items-center gap-1 text-xs font-semibold" aria-label="Custom 플랜 진행 단계">
          {flow.map((f, k) => (
            <li key={f} className="flex items-center gap-1">
              <span className={`inline-flex items-center gap-1 rounded-full px-2 py-1 ${k < flow.length - 1 ? 'bg-teal-50 text-teal-800' : 'bg-teal-700 text-white'}`}>
                {k < flow.length - 1 && <Check className="size-3" aria-hidden />}
                {f}
              </span>
              {k < flow.length - 1 && <ChevronRight className="size-3.5 text-stone-400" aria-hidden />}
            </li>
          ))}
        </ol>
      </div>
      <div className="border-t border-stone-200/70 bg-teal-50/40 p-4 sm:p-5 md:border-t-0 md:border-l">
        <p className="text-xs font-semibold text-teal-800">Custom 플랜으로 추가된 기능</p>
        <ul className="mt-3 grid gap-3 sm:grid-cols-2">
          {features.map(([Icon, t, d]) => (
            <li key={t} className="flex gap-2.5">
              <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-white text-teal-700 ring-1 ring-teal-100">
                <Icon className="size-4" aria-hidden />
              </span>
              <span className="min-w-0 text-sm">
                <b className="block text-stone-900">{t}</b>
                <span className="text-xs text-pretty text-stone-600">{d}</span>
              </span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

const NOTE: Record<NoteTone, { box: string; Icon: typeof Check }> = {
  good: { box: 'bg-teal-50 text-teal-950 ring-teal-200', Icon: CircleCheck },
  warn: { box: 'bg-amber-50 text-amber-950 ring-amber-200', Icon: TriangleAlert },
  bad: { box: 'bg-rose-50 text-rose-950 ring-rose-200', Icon: TriangleAlert },
  info: { box: 'bg-stone-50 text-stone-800 ring-stone-200', Icon: ClipboardList },
};

type Focus = { start: number; asked: number; hours: number } | null;

function Side({ kind, story, snap, hours, focus }: { kind: 'before' | 'after'; story: GolfStory; snap: SideSnap; hours: number[]; focus: Focus }) {
  const after = kind === 'after';
  const note = NOTE[snap.note.tone];
  const cols = `4.5rem repeat(${hours.length}, minmax(0, 1fr))`;
  const inFocus = (h: number) => !!focus && h >= focus.start && h < focus.start + focus.hours;
  const inAsked = (h: number) => after && !!focus && focus.asked !== focus.start && h >= focus.asked && h < focus.asked + focus.hours;
  // 적용 전 화면은 손님이 요청한 시간을 그대로 강조한다(대안 시간 제안이 없으므로)
  const focusOf = (h: number) => (after ? inFocus(h) : !!focus && h >= focus.asked && h < focus.asked + focus.hours);

  return (
    <section className={`${card} overflow-hidden ${after ? 'ring-2 ring-teal-600/70' : ''}`} aria-label={after ? '적용 후: Custom 맞춤 배정' : '적용 전: 공통 예약 엔진'}>
      <header className={`flex flex-wrap items-center gap-x-2 gap-y-1 px-4 py-3 ${after ? 'bg-teal-700 text-white' : 'bg-stone-100 text-stone-800'}`}>
        <span className={`rounded-md px-1.5 py-0.5 text-[11px] font-bold ${after ? 'bg-white/15' : 'bg-white text-stone-600 ring-1 ring-stone-200'}`}>{after ? '적용 후' : '적용 전'}</span>
        <h3 className="text-sm font-bold">{after ? 'Custom · 타석·장비 맞춤 배정' : '공통 예약 엔진'}</h3>
        <p className={`ml-auto text-xs ${after ? 'text-teal-100' : 'text-stone-500'}`}>{after ? '조건·재고를 같이 보고 배정' : '손님이 고른 룸 고정 · 장비는 메모'}</p>
      </header>

      <div className="grid gap-4 p-4">
        {/* 이번 단계 결과 */}
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={snap.note.title}
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, transition: { duration: 0.1 } }}
            className={`flex min-h-[5.5rem] gap-2.5 rounded-xl p-3 ring-1 ${note.box}`}
          >
            <note.Icon className="mt-0.5 size-4 shrink-0" aria-hidden />
            <div className="min-w-0 text-sm">
              <p className="font-bold text-pretty">{snap.note.title}</p>
              <p className="mt-0.5 text-xs text-pretty opacity-85">{snap.note.body}</p>
            </div>
          </motion.div>
        </AnimatePresence>

        {/* 시간표 + 장비 */}
        <div className="-mx-4 overflow-x-auto px-4 pt-2">
          <div className="min-w-[20rem]">
            <LayoutGroup id={kind}>
              <div className="grid gap-x-1.5 gap-y-2.5" style={{ gridTemplateColumns: cols }}>
                <span />
                {hours.map((h) => (
                  <span key={h} className={`pb-0.5 text-center text-xs font-semibold tabular-nums ${focusOf(h) ? 'text-teal-800' : 'text-stone-500'}`}>
                    {h}시
                  </span>
                ))}
                {story.bays.map((bay) => (
                  <BayRow key={bay.id} side={kind} bay={bay} hours={hours} bookings={snap.bookings.filter((b) => b.bay === bay.id)} focusOf={focusOf} inAsked={inAsked} bays={story.bays} />
                ))}
              </div>
            </LayoutGroup>

            {/* 거절된 예약 */}
            <div className="mt-2 min-h-7">
              <AnimatePresence initial={false}>
                {snap.rejected.map((r) => (
                  <motion.p
                    key={r.id}
                    initial={{ opacity: 0, y: -4 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="inline-flex items-center gap-1 rounded-lg bg-rose-50 px-2 py-1 text-xs font-semibold text-rose-800 ring-1 ring-rose-200"
                  >
                    <Ban className="size-3.5" aria-hidden />
                    <span className="line-through">
                      {r.name} {r.party}인 {r.start}~{r.start + r.hours}시
                    </span>
                    거절
                  </motion.p>
                ))}
              </AnimatePresence>
            </div>

            {/* 대여 클럽 재고 */}
            <div className="mt-2 grid gap-1.5 border-t border-dashed border-stone-200 pt-3" style={{ gridTemplateColumns: cols }} role="group" aria-label="시간대별 대여 클럽 사용량">
              {CLUB_KINDS.map((k) => (
                <ClubRow key={k} label={CLUB_LABEL[k]} stock={story.stock[k]} use={snap.clubs[k]} hours={hours} tracked={after} />
              ))}
            </div>
          </div>
        </div>

        <dl className="grid grid-cols-4 gap-2 text-center">
          <MiniKpi label="받은 예약" value={`${snap.kpi.accepted}건`} />
          <MiniKpi label="거절" value={`${snap.kpi.rejected}건`} bad={snap.kpi.rejected > 0} />
          <MiniKpi label="현장 문제" value={`${snap.kpi.issues}건`} bad={snap.kpi.issues > 0} />
          <MiniKpi label="매출" value={`${(snap.kpi.revenue / 10_000).toLocaleString('ko-KR')}만원`} />
        </dl>
      </div>
    </section>
  );
}

function BayRow({
  side,
  bay,
  hours,
  bookings,
  focusOf,
  inAsked,
  bays,
}: {
  side: string;
  bay: Bay;
  hours: number[];
  bookings: ShownBooking[];
  focusOf: (h: number) => boolean;
  inAsked: (h: number) => boolean;
  bays: Bay[];
}) {
  return (
    <>
      <div className="flex flex-col justify-center gap-0.5">
        <span className="text-xs font-bold text-stone-800">{bay.name}</span>
        <span className={`w-fit rounded px-1 text-[10px] font-semibold ${bay.lefty ? 'bg-violet-100 text-violet-900' : bay.capacity > 4 ? 'bg-sky-100 text-sky-900' : 'bg-stone-100 text-stone-600'}`}>{bay.tag}</span>
      </div>
      <div className="relative grid h-[4.25rem] gap-1.5" style={{ gridColumn: '2 / -1', gridTemplateColumns: `repeat(${hours.length}, minmax(0, 1fr))` }}>
        {hours.map((h, k) => (
          <span
            key={h}
            style={{ gridColumn: k + 1, gridRow: 1 }}
            className={`rounded-lg transition-colors duration-300 ${focusOf(h) ? 'bg-teal-50 ring-1 ring-teal-300' : inAsked(h) ? 'bg-stone-200/70 ring-1 ring-stone-300' : 'bg-stone-50 ring-1 ring-stone-100'}`}
            aria-hidden
          />
        ))}
        {bookings.map((b) => (
          <Block key={b.id} side={side} b={b} from={hours[0]} bays={bays} />
        ))}
      </div>
    </>
  );
}

const short = (bays: Bay[], id: number) => bays.find((x) => x.id === id)?.name.replace(' 룸', '') ?? '';

function Block({ side, b, from, bays }: { side: string; b: ShownBooking; from: number; bays: Bay[] }) {
  const issue = b.status !== 'OK';
  const problem = b.status === 'HAND_MISMATCH' ? '좌타 불가 룸' : '클럽 부족';
  const tone = issue ? 'bg-rose-100 text-rose-950 ring-1 ring-rose-300' : 'bg-teal-600 text-white';
  const ring = b.fresh ? (issue ? 'outline-2 outline-offset-2 outline-rose-500' : 'outline-2 outline-offset-2 outline-teal-500') : b.movedFrom ? 'outline-2 outline-offset-2 outline-amber-400' : '';
  const label = [
    `${b.name} ${b.party}인 ${b.hand === 'L' ? '좌타' : '우타'} ${b.start}~${b.start + b.hours}시`,
    rentText(b.rent),
    issue && problem,
    b.movedFrom != null && `${short(bays, b.movedFrom)}번 룸에서 옮겨옴`,
    b.askedStart != null && b.fresh && `${b.askedStart}시 요청을 ${b.start}시로 조정`,
  ]
    .filter(Boolean)
    .join(', ');
  return (
    <motion.div
      layout
      layoutId={`${side}-${b.id}`}
      initial={b.movedFrom != null ? false : { opacity: 0, scale: 0.92 }}
      animate={{ opacity: 1, scale: 1 }}
      style={{ gridColumn: `${b.start - from + 1} / span ${b.hours}`, gridRow: 1 }}
      className={`relative z-[1] flex min-w-0 flex-col justify-center rounded-lg px-2 py-1 ${tone} ${ring}`}
      role="img"
      aria-label={label}
      title={label}
    >
      <p className="flex min-w-0 items-center gap-1 text-xs font-bold">
        {issue && <TriangleAlert className="size-3.5 shrink-0" aria-hidden />}
        <span className="truncate">{b.name}</span>
      </p>
      <p className={`truncate text-[11px] ${issue ? 'font-semibold text-rose-800' : 'text-teal-50'}`}>
        {b.party}인 · {b.hand === 'L' ? '좌타' : '우타'} · {issue ? problem : rentText(b.rent)}
      </p>
      {b.movedFrom != null && (
        <span className="absolute -top-2.5 right-1 inline-flex items-center gap-0.5 rounded-full bg-amber-400 px-1.5 py-0.5 text-[10px] font-bold text-amber-950 shadow">
          <ArrowRightLeft className="size-3" aria-hidden />
          {short(bays, b.movedFrom)}→{short(bays, b.bay)}
        </span>
      )}
      {b.askedStart != null && b.fresh && (
        <span className="absolute -top-2.5 right-1 inline-flex items-center gap-0.5 rounded-full bg-white px-1.5 py-0.5 text-[10px] font-bold text-teal-800 shadow ring-1 ring-teal-200">
          <Clock className="size-3" aria-hidden />
          {b.askedStart}시→{b.start}시
        </span>
      )}
    </motion.div>
  );
}

function ClubRow({ label, stock, use, hours, tracked }: { label: string; stock: number; use: number[]; hours: number[]; tracked: boolean }) {
  return (
    <>
      <div className="flex flex-col justify-center">
        <span className="text-[11px] font-bold text-stone-700">{label}</span>
        <span className="text-[10px] text-stone-500">재고 {stock}세트</span>
      </div>
      {hours.map((h, k) => {
        const n = use[k];
        const over = n > stock;
        return (
          <div
            key={h}
            className={`relative grid h-8 place-items-center overflow-hidden rounded-md text-[11px] font-bold tabular-nums ring-1 ${over ? 'bg-rose-600 text-white ring-rose-600' : 'bg-white text-stone-700 ring-stone-200'}`}
            role="img"
            aria-label={`${h}시 ${label} ${n}/${stock}세트${over ? ', 재고 초과' : ''}`}
          >
            {!over && n > 0 && (
              <motion.span
                className={`absolute inset-x-0 bottom-0 ${tracked ? 'bg-teal-100' : 'bg-stone-200'}`}
                initial={false}
                animate={{ height: `${stock > 0 ? Math.min(1, n / stock) * 100 : 100}%` }}
                aria-hidden
              />
            )}
            <span className="relative">{n === 0 ? '–' : `${n}/${stock}`}</span>
          </div>
        );
      })}
    </>
  );
}

function MiniKpi({ label, value, bad }: { label: string; value: string; bad?: boolean }) {
  return (
    <div className="rounded-xl bg-stone-50 px-1 py-2">
      <dt className="text-[11px] text-stone-500">{label}</dt>
      <dd className={`text-sm font-bold tabular-nums ${bad ? 'text-rose-700' : 'text-stone-900'}`}>{value}</dd>
    </div>
  );
}

function Compare({ before, after }: { before: SideSnap; after: SideSnap }) {
  const b = before.kpi;
  const a = after.kpi;
  // 금액은 좁은 화면에서 만원 단위로 줄인다
  const money = (n: number, sign = false) => {
    const s = sign ? (n > 0 ? '+' : '−') : '';
    const v = Math.abs(n);
    return (
      <>
        <span className="sm:hidden">{s}{(v / 10_000).toLocaleString('ko-KR')}만원</span>
        <span className="hidden sm:inline">{s}{won(v)}</span>
      </>
    );
  };
  const count = (n: number, sign = false) => `${sign ? (n > 0 ? '+' : '−') : ''}${Math.abs(n)}건`;
  const rows: [string, ReactNode, ReactNode, number, (n: number, sign?: boolean) => ReactNode, boolean][] = [
    ['받은 예약', count(b.accepted), count(a.accepted), a.accepted - b.accepted, count, a.accepted >= b.accepted],
    ['거절', count(b.rejected), count(a.rejected), a.rejected - b.rejected, count, a.rejected <= b.rejected],
    ['현장 문제', count(b.issues), count(a.issues), a.issues - b.issues, count, a.issues <= b.issues],
    ['저녁 매출', money(b.revenue), money(a.revenue), a.revenue - b.revenue, money, a.revenue >= b.revenue],
  ];
  return (
    <section className={`${card} mt-4 overflow-hidden`} aria-label="적용 전후 비교">
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-stone-50 text-xs text-stone-500">
            <tr>
              <th scope="col" className="px-3 py-2.5 sm:px-4 text-left font-semibold">누적</th>
              <th scope="col" className="px-3 py-2.5 sm:px-4 text-right font-semibold">적용 전</th>
              <th scope="col" className="px-3 py-2.5 sm:px-4 text-right font-semibold text-teal-800">적용 후</th>
              <th scope="col" className="px-3 py-2.5 sm:px-4 text-right font-semibold">차이</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-stone-100 whitespace-nowrap tabular-nums">
            {rows.map(([label, bv, av, d, fmt, good]) => (
              <tr key={label}>
                <th scope="row" className="px-3 py-2.5 sm:px-4 text-left font-semibold text-stone-700">{label}</th>
                <td className="px-3 py-2.5 sm:px-4 text-right text-stone-600">{bv}</td>
                <td className="px-3 py-2.5 sm:px-4 text-right font-bold text-teal-800">{av}</td>
                <td className={`px-3 py-2.5 text-right font-bold sm:px-4 ${d === 0 ? 'text-stone-400' : good ? 'text-teal-700' : 'text-rose-700'}`}>
                  {d === 0 ? '–' : fmt(d, true)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="border-t border-stone-100 px-4 py-2.5 text-xs text-pretty text-stone-500">
        요금은 가정값이에요: 18홀 1인 {won(PRICE_PER_PERSON)}, 대여 클럽 1세트 {won(CLUB_FEE)}. 현장 문제는 좌타 손님의 룸 교체 불가·대여 클럽 부족이고, 좌타 손님을 우타 전용 룸에 받은 경우는 현장에서 바꿔 줄 룸이 없어 환불로 계산했어요.
      </p>
    </section>
  );
}
