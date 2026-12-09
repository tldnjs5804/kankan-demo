'use client';
// 사장님 "칸칸 한눈에 보기" 재생기: 서버가 실제 엔진으로 만든 하루 스냅샷(OwnerStory)을 챕터별로 보여 주고,
// 이어서 하루 정산·요금제, 데이터 기반 운영 최적화, 업종 모듈 패널까지 한 화면에서 넘겨 본다.
// 같은 손님 블록은 layoutId로 이어져 있어 D 손님이 C룸 → A룸으로, F 손님이 20시 → 15시로 옮겨 가는 모습이 그대로 보인다.
// 오른쪽 손님 휴대폰이 장면을 넘기다가 손님이 버튼을 누른 순간(완료 장면)에 사장님 시간표가 함께 바뀐다.
import { AnimatePresence, LayoutGroup, MotionConfig, motion } from 'framer-motion';
import {
  BarChart3,
  Boxes,
  CalendarCheck2,
  CalendarX2,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CircleDollarSign,
  MessageSquareText,
  Pause,
  Play,
  Receipt,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { CustomerPhone } from './CustomerPhone';
import { INSIGHT_FRAMES, InsightsPanel, type InsightDefaults } from './flow/InsightsPanel';
import { ModulesPanel } from './flow/ModulesPanel';
import { SettlePanel } from './flow/SettlePanel';
import { HOUR } from '@/lib/engine';
import type { Insights } from '@/lib/engine/insights';
import { STAGE_LABEL, fmtTime } from '@/lib/format';
import { STORY_CHAPTERS } from '@/lib/chapters';
import type { BlockKind, Letter, OwnerStory, StoryGone, StorySms } from '@/lib/service/story';

const SCENE_MS = 1700;
const HOLD_MS = 1500;
const PANEL_MS = 8000;
const INSIGHT_MS = 5000;

const SMS_KIND: Record<string, string> = { CONFIRM: '예약 확정', WAITLIST: '대기 등록', OFFER: '자리 안내', RECONFIRM: '재확인', CANCEL: '취소', NOSHOW: '노쇼' };
const SCENE_LABEL: Record<string, string> = {
  grid: '시간표', book: '예약 시트', wait: '대기 시트', me: '내 예약', sms: '문자 받음', offer: '자리 안내 링크',
  reconfirm: '재확인', pull: '당김 제안', deal: '타임딜', qr: 'QR 체크인', done: '완료',
};
const VAC_STAGE: Record<string, string> = { RANK1: '1순위 대기자 안내 중', RANK2: '2순위 대기자 안내 중', PULL: '당김 안내 중', TIMEDEAL: '타임딜 공개 중' };
const KIND_LABEL: Record<BlockKind, string> = { direct: '예약', waitlist: '대기 확정', moved: '옮겨옴', pulled: '당김', timedeal: '타임딜' };
const KIND_CLS: Record<BlockKind, string> = {
  direct: 'bg-teal-600 text-white',
  waitlist: 'bg-teal-800 text-white',
  moved: 'bg-teal-800 text-white',
  pulled: 'bg-sky-700 text-white',
  timedeal: 'bg-amber-400 text-amber-950',
};
const GONE_LABEL: Record<StoryGone['why'], string> = { CANCEL: '취소', NO_RECONFIRM: '무응답 취소', NO_SHOW: '노쇼' };

type PanelKey = 'settle' | 'insights' | 'modules';
type ChapterKey = (typeof STORY_CHAPTERS)[number]['key'] | PanelKey;
const PANEL_CHAPTERS: { key: PanelKey; label: string; hook: string }[] = [
  { key: 'settle', label: '정산 · 요금제', hook: '되찾은 매출로 월 구독료 본전, 몇 건이면 될까' },
  { key: 'insights', label: '데이터 최적화', hook: '쌓인 이력으로 문자 시점·대기시간·할인율을 매장에 맞게' },
  { key: 'modules', label: '업종 모듈', hook: '같은 엔진 위에 업종별 자원만 갈아 끼운다' },
];
const CHAPTERS: { key: ChapterKey; label: string; hook: string }[] = [...STORY_CHAPTERS, ...PANEL_CHAPTERS];
const PANEL_ICON = { settle: Receipt, insights: BarChart3, modules: Boxes } as const;
const PANEL_LEAD: Record<PanelKey, string> = {
  settle: '오늘 비었던 칸이 어떻게 다시 찼는지 정산하고, 되찾은 매출로 칸칸 월 구독료를 몇 건이면 메우는지 따져 봐요.',
  insights: '취소·노쇼율, 수락까지 걸린 시간, 문자 응답률, 고객별 이행 이력을 매주 다시 계산해 설정값을 추천해요. 추천은 버튼 한 번으로 데모 매장(연습실) 설정에 반영돼요.',
  modules: '대기·연쇄 이동·당김·타임딜·재확인·QR은 하나의 공통 엔진이고, 업종마다 예약 대상 자원과 소요 시간 규칙만 바뀌어요.',
};

type Frame = { kind: 'step'; i: number; chapter: ChapterKey } | { kind: 'panel'; panel: PanelKey; sub: number; chapter: ChapterKey };

export function OwnerFlow({
  story,
  insights,
  storeSlug,
  defaults,
  initialChapter,
}: {
  story: OwnerStory;
  insights: Insights;
  storeSlug: string;
  defaults: InsightDefaults;
  initialChapter?: string;
}) {
  const frames = useMemo<Frame[]>(
    () => [
      ...story.steps.map((st, i): Frame => ({ kind: 'step', i, chapter: st.chapter })),
      { kind: 'panel', panel: 'settle', sub: 0, chapter: 'settle' },
      ...INSIGHT_FRAMES.map((_, sub): Frame => ({ kind: 'panel', panel: 'insights', sub, chapter: 'insights' })),
      { kind: 'panel', panel: 'modules', sub: 0, chapter: 'modules' },
    ],
    [story],
  );
  const [f, setF] = useState(() => (initialChapter ? Math.max(0, frames.findIndex((x) => x.chapter === initialChapter)) : 0));
  const [sc, setSc] = useState(0);
  const [playing, setPlaying] = useState(false);
  const last = frames.length - 1;
  const frame = frames[f];
  const chapterIdx = CHAPTERS.findIndex((c) => c.key === frame.chapter);
  const chapter = CHAPTERS[chapterIdx];

  // 패널 프레임에서는 하루 마지막 스텝을 기준으로 둔다
  const i = frame.kind === 'step' ? frame.i : story.steps.length - 1;
  const step = story.steps[i];
  const scenes = frame.kind === 'step' ? step.scenes : [];
  const commitAt = Math.max(0, scenes.findIndex((x) => x.kind === 'done'));
  const committed = frame.kind !== 'step' || sc >= commitAt;
  const empty = useMemo(
    () => ({ ...story.steps[0], blocks: [], gone: [], waits: [], vacancies: [], offers: [], sms: [], kpi: { booked: 0, waiting: 0, open: 0, filled: 0, recovered: 0, sms: 0, noShows: 0 } }),
    [story],
  );
  // 손님이 버튼을 누르기 전에는 직전 단계 시간표를 보여 준다
  const s = committed ? step : { ...(story.steps[i - 1] ?? empty), focus: step.focus, actor: step.actor, now: step.now };

  // 단계 안의 휴대폰 장면 자동 넘김
  useEffect(() => {
    if (frame.kind !== 'step' || sc >= scenes.length - 1) return;
    const t = setTimeout(() => setSc((x) => x + 1), SCENE_MS);
    return () => clearTimeout(t);
  }, [frame.kind, sc, scenes.length, f]);

  // 자동 재생: 스텝은 마지막 장면을 잠깐 보여 준 뒤, 패널은 정해진 시간 뒤 다음 프레임
  useEffect(() => {
    if (!playing) return;
    if (frame.kind === 'step' && sc < scenes.length - 1) return;
    if (f >= last) {
      setPlaying(false);
      return;
    }
    const wait = frame.kind === 'step' ? HOLD_MS : frame.panel === 'insights' ? INSIGHT_MS : PANEL_MS;
    const t = setTimeout(() => {
      setF((x) => Math.min(last, x + 1));
      setSc(0);
    }, wait);
    return () => clearTimeout(t);
  }, [playing, frame, sc, scenes.length, f, last]);

  // 최적화 패널: 자동 재생 중 강조 카드가 화면 밖이면 보이도록
  const insightFocus = frame.kind === 'panel' && frame.panel === 'insights' ? INSIGHT_FRAMES[frame.sub].key : null;
  useEffect(() => {
    if (!insightFocus || !playing) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    document.getElementById(`insight-${insightFocus}`)?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'nearest' });
  }, [insightFocus, playing]);

  const hours = useMemo(() => Array.from({ length: Math.round((story.to - story.from) / HOUR) }, (_, k) => story.from + k * HOUR), [story]);
  const sms = useMemo(
    () => story.steps.slice(0, committed ? i + 1 : i).flatMap((st, si) => st.sms.map((m, mi) => ({ ...m, key: `${si}-${mi}`, fresh: si === i }))).reverse(),
    [story, i, committed],
  );
  const roomName = (id: number) => story.resources.find((r) => r.id === id)?.name ?? '';

  const go = (n: number) => {
    setPlaying(false);
    setF(Math.max(0, Math.min(last, n)));
    setSc(0);
  };
  const atEnd = f === last;
  const scene = scenes[Math.min(sc, scenes.length - 1)];
  const who = scene ? story.cast.find((c) => c.letter === scene.who) : undefined;

  return (
    <MotionConfig reducedMotion="user" transition={{ type: 'spring', damping: 30, stiffness: 260 }}>
      {/* 재생 컨트롤 + 챕터 */}
      <div className="sticky top-0 z-10 -mx-4 mt-4 border-b border-stone-200/70 bg-stone-50/90 px-4 py-2.5 backdrop-blur sm:top-10">
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => go(f - 1)} disabled={f === 0} className={ctl} aria-label="이전 단계">
            <ChevronLeft className="size-5" aria-hidden />
          </button>
          <button
            type="button"
            onClick={() => (atEnd ? (setF(0), setSc(0), setPlaying(true)) : setPlaying((p) => !p))}
            className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl bg-teal-700 px-4 text-sm font-semibold text-white shadow-sm transition-[background-color,transform] duration-150 hover:bg-teal-800 active:scale-[0.97]"
          >
            {atEnd ? <RotateCcw className="size-4" aria-hidden /> : playing ? <Pause className="size-4" aria-hidden /> : <Play className="size-4" aria-hidden />}
            {atEnd ? '처음부터' : playing ? '일시정지' : '자동 재생'}
          </button>
          <button type="button" onClick={() => go(f + 1)} disabled={atEnd} className={ctl} aria-label="다음 단계">
            <ChevronRight className="size-5" aria-hidden />
          </button>
          <p className="ml-1 min-w-0 truncate text-xs text-stone-500">
            <b className="text-stone-800">{chapter.label}</b> · {chapter.hook}
          </p>
          <span className="ml-auto shrink-0 text-xs font-semibold text-stone-500 tabular-nums">
            {f + 1}/{last + 1}
          </span>
        </div>
        <ol className="mt-2 flex snap-x gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none]" aria-label="챕터">
          {CHAPTERS.map((c, ci) => {
            const own = frames.map((fr, k) => ({ fr, k })).filter(({ fr }) => fr.chapter === c.key);
            const here = ci === chapterIdx;
            const done = ci < chapterIdx;
            return (
              <li key={c.key} className="min-w-[7.75rem] flex-1 snap-start">
                <button
                  type="button"
                  onClick={() => go(own[0].k)}
                  aria-label={`${ci + 1}장 ${c.label}`}
                  aria-current={here ? 'step' : undefined}
                  className={`flex min-h-8 w-full items-center gap-1.5 rounded-lg px-1.5 text-left text-xs font-semibold transition-colors ${
                    here ? 'text-teal-800' : done ? 'text-stone-700 hover:bg-stone-200/60' : 'text-stone-500 hover:bg-stone-200/60'
                  }`}
                >
                  <span className={`grid size-5 shrink-0 place-items-center rounded-full text-[10px] font-bold ${here ? 'bg-teal-700 text-white' : done ? 'bg-teal-100 text-teal-800' : 'bg-stone-200 text-stone-600'}`}>
                    {ci + 1}
                  </span>
                  <span className="truncate">{c.label}</span>
                </button>
                <div className="flex gap-0.5 px-1.5">
                  {own.map(({ fr, k }) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => go(k)}
                      aria-label={fr.kind === 'step' ? `${fr.i + 1}단계: ${story.steps[fr.i].title}` : `${c.label}${fr.panel === 'insights' ? `: ${INSIGHT_FRAMES[fr.sub].label}` : ''}`}
                      aria-current={k === f ? 'step' : undefined}
                      className="group flex h-4 flex-1 items-center"
                    >
                      <span className={`h-1 w-full rounded-full transition-colors duration-300 ${k < f ? 'bg-teal-600' : k === f ? 'bg-teal-800' : 'bg-stone-300 group-hover:bg-stone-400'}`} />
                    </button>
                  ))}
                </div>
              </li>
            );
          })}
        </ol>
      </div>

      {/* 지금 일어난 일 */}
      <AnimatePresence mode="wait" initial={false}>
        <motion.section
          key={frame.kind === 'step' ? step.key : `${frame.panel}-${frame.sub}`}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -4, transition: { duration: 0.12 } }}
          className="mt-4 flex gap-3 rounded-2xl bg-white p-4 shadow-[0_1px_2px_rgba(28,25,23,0.05),0_8px_24px_-16px_rgba(28,25,23,0.18)] ring-1 ring-stone-200/70"
          aria-live={playing ? 'off' : 'polite'}
        >
          {frame.kind === 'step' ? <Avatar letter={step.actor} size="lg" active /> : <PanelIcon panel={frame.panel} />}
          <div className="min-w-0">
            <p className="text-xs font-semibold text-teal-700">
              {chapterIdx + 1}장 {chapter.label}
              {frame.kind === 'step' && <span className="text-stone-500 tabular-nums"> · {i + 1}단계 · {fmtTime(step.now)}</span>}
              {frame.kind === 'panel' && frame.panel === 'insights' && <span className="text-stone-500 tabular-nums"> · {frame.sub + 1}/{INSIGHT_FRAMES.length}</span>}
            </p>
            <h2 className="text-base font-bold tracking-tight text-pretty">
              {frame.kind === 'step' ? step.title : frame.panel === 'insights' ? INSIGHT_FRAMES[frame.sub].label : chapter.hook}
            </h2>
            <p className="mt-1 text-sm text-pretty text-stone-600">{frame.kind === 'step' ? step.owner : PANEL_LEAD[frame.panel]}</p>
          </div>
        </motion.section>
      </AnimatePresence>

      {frame.kind === 'panel' ? (
        <div className="mt-4">
          {frame.panel === 'settle' && <SettlePanel story={story} />}
          {frame.panel === 'insights' && <InsightsPanel ins={insights} storeSlug={storeSlug} defaults={defaults} focus={insightFocus} />}
          {frame.panel === 'modules' && <ModulesPanel />}
        </div>
      ) : (
        <div className="mt-4 grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_19rem]">
          <div className="grid min-w-0 grid-cols-1 content-start gap-4">
            {/* 시간표 */}
            <section className={card} aria-label={`${story.storeName} 시간표`}>
              <div className="flex flex-wrap items-center justify-between gap-2 px-4 pt-4">
                <h3 className="text-sm font-bold">
                  {story.storeName} · 오늘 <span className="font-normal text-stone-500 tabular-nums">지금 {fmtTime(s.now)}</span>
                </h3>
                <Legend />
              </div>
              <LayoutGroup>
                <div className="overflow-x-auto">
                  <div className="grid min-w-[38rem] gap-1.5 p-3 sm:p-4" style={{ gridTemplateColumns: `3.25rem repeat(${hours.length}, minmax(0, 1fr))` }}>
                    <span />
                    {hours.map((h) => (
                      <span key={h} className="pb-1 text-center text-xs font-semibold text-stone-500 tabular-nums">{fmtTime(h)}</span>
                    ))}
                    {story.resources.map((r) => (
                      <Row key={r.id} rid={r.id} name={r.name} hours={hours} step={s} />
                    ))}
                  </div>
                </div>
              </LayoutGroup>
            </section>

            {/* 숫자 */}
            <section aria-label="지금 상태">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <Kpi Icon={CalendarCheck2} label="예약" value={`${s.kpi.booked}`} tone="text-teal-700 bg-teal-50" />
                <Kpi Icon={CalendarX2} label="열린 공실" value={`${s.kpi.open}`} tone="text-orange-600 bg-orange-50" />
                <Kpi Icon={Sparkles} label="다시 채운 칸" value={`${s.kpi.filled}`} tone="text-teal-700 bg-teal-50" />
                <Kpi Icon={CircleDollarSign} label="되찾은 매출" value={`${s.kpi.recovered.toLocaleString('ko-KR')}원`} tone="text-teal-700 bg-teal-50" />
              </div>
              <p className="mt-2 flex flex-wrap gap-1.5 text-xs text-stone-600">
                <Chip>대기 손님 {s.kpi.waiting}명</Chip>
                <Chip>자동 문자 {s.kpi.sms}건</Chip>
                <Chip>노쇼 {s.kpi.noShows}건</Chip>
                <Chip strong>사장님 조작 0회</Chip>
              </p>
            </section>
          </div>

          {/* 손님 휴대폰: 사장님 화면과 같은 순간 */}
          {scene && who && (
            <aside className="lg:sticky lg:top-40 lg:col-start-2 lg:row-span-2 lg:row-start-1" aria-label="손님 휴대폰 화면">
              <div className="mb-2 flex items-center justify-center gap-2 text-sm">
                <Avatar letter={scene.who} active />
                <p>
                  <b>{who.name}</b> <span className="text-stone-500">손님 휴대폰</span>
                </p>
              </div>
              <CustomerPhone story={story} scene={scene} sceneKey={`${f}-${sc}`} now={step.now} />
              <ol className="mt-3 flex justify-center gap-1.5" aria-label="손님 화면 장면">
                {scenes.map((x, k) => (
                  <li key={k}>
                    <button
                      type="button"
                      onClick={() => {
                        setPlaying(false);
                        setSc(k);
                      }}
                      aria-label={`장면 ${k + 1}: ${SCENE_LABEL[x.kind]}`}
                      aria-current={k === sc ? 'step' : undefined}
                      className="flex h-8 items-center px-0.5"
                    >
                      <span className={`block h-1.5 rounded-full transition-[width,background-color] duration-300 ${k === sc ? 'w-6 bg-stone-800' : 'w-1.5 bg-stone-300'}`} />
                    </button>
                  </li>
                ))}
              </ol>
              <p className="mt-1 text-center text-xs text-stone-500">{committed ? '손님이 누른 결과가 왼쪽 사장님 화면에 바로 반영돼요' : '손님이 화면을 보는 중…'}</p>
            </aside>
          )}

          <div className="grid min-w-0 grid-cols-1 content-start gap-4 sm:grid-cols-2 lg:col-start-1">
            {/* 손님별 상태 */}
            <section className={`${card} p-4`} aria-label="손님">
              <h3 className="text-sm font-bold">손님 {story.cast.length}명</h3>
              <ul className="mt-3 grid gap-2.5">
                {story.cast.map((c) => {
                  const seen = story.steps.slice(0, committed ? i + 1 : i).some((st) => st.actor === c.letter || st.blocks.some((b) => b.who === c.letter));
                  const b = s.blocks.find((x) => x.who === c.letter);
                  const ws = s.waits.filter((w) => w.who === c.letter);
                  const off = s.offers.find((o) => o.who === c.letter);
                  const gone = [...s.gone].reverse().find((g) => g.who === c.letter);
                  return (
                    <li key={c.letter} className={`flex items-start gap-2.5 transition-opacity duration-300 ${seen ? '' : 'opacity-35'}`}>
                      <Avatar letter={c.letter} active={step.actor === c.letter} />
                      <div className="min-w-0 text-sm">
                        <p className="font-semibold">{c.name}</p>
                        <p className="text-xs text-pretty text-stone-500 tabular-nums">
                          {!seen && '아직 예약 전'}
                          {seen && b && (
                            <span className="text-stone-700">
                              {roomName(b.resourceId)} {fmtTime(b.startAt)} {KIND_LABEL[b.kind]}
                              {b.discountPct > 0 && ` · ${b.discountPct}% 할인`}
                              {b.checkedIn && <span className="font-semibold text-teal-800"> · 체크인 완료</span>}
                            </span>
                          )}
                          {seen && !b && gone && ws.length === 0 && (
                            <span className={gone.why === 'NO_SHOW' ? 'font-semibold text-rose-700' : ''}>
                              {roomName(gone.resourceId)} {fmtTime(gone.startAt)} {gone.why === 'CANCEL' ? '직접 취소' : gone.why === 'NO_RECONFIRM' ? '재확인 무응답 → 자동 취소' : '노쇼 자동 판정'}
                            </span>
                          )}
                          {ws.map((w) => (
                            <span key={`${w.rank}-${w.resourceId}`} className="block">
                              {w.rank}순위 대기: {roomName(w.resourceId)} {fmtTime(w.startAt)}
                              {w.sourceResourceId != null && w.sourceStartAt != null && <span> (자리 나면 {roomName(w.sourceResourceId)} {fmtTime(w.sourceStartAt)}에서 옮김)</span>}
                            </span>
                          ))}
                          {off && (
                            <span className="block font-semibold text-orange-700">
                              {off.pull ? '당김 제안' : '자리 안내'} 문자 받음 · {fmtTime(off.expiresAt)}까지 확정 가능
                            </span>
                          )}
                        </p>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>

            {/* 문자 발송 */}
            <section className={`${card} p-4`} aria-label="자동 발송 문자">
              <h3 className="flex items-center gap-1.5 text-sm font-bold">
                <MessageSquareText className="size-4 text-stone-500" aria-hidden />
                자동 발송 문자 <span className="font-normal text-stone-500">{sms.length}건</span>
              </h3>
              <ul className="mt-3 grid max-h-[34rem] gap-2 overflow-y-auto overscroll-contain pr-1">
                <AnimatePresence initial={false}>
                  {sms.map((m) => (
                    <Sms key={m.key} m={m} fresh={m.fresh} name={story.cast.find((c) => c.letter === m.to)?.name ?? ''} />
                  ))}
                </AnimatePresence>
              </ul>
            </section>
          </div>
        </div>
      )}
    </MotionConfig>
  );
}

const card = 'rounded-[20px] bg-white shadow-[0_1px_2px_rgba(28,25,23,0.05),0_8px_24px_-16px_rgba(28,25,23,0.18)] ring-1 ring-stone-200/70';
const ctl = 'grid size-11 shrink-0 place-items-center rounded-xl bg-white text-stone-700 ring-1 ring-stone-200 transition-[background-color,transform] duration-150 hover:bg-stone-100 active:scale-[0.97] disabled:opacity-40';

type Step = OwnerStory['steps'][number];

function Row({ rid, name, hours, step }: { rid: number; name: string; hours: number[]; step: Step }) {
  const inCell = (t: number, h: number) => t >= h && t < h + HOUR;
  return (
    <>
      <span className="flex items-center text-xs font-bold text-stone-700">{name}</span>
      {hours.map((h) => {
        const block = step.blocks.find((b) => b.resourceId === rid && inCell(b.startAt, h));
        const covered = step.blocks.some((b) => b.resourceId === rid && b.startAt < h + HOUR && b.endAt > h);
        const vac = step.vacancies.find((v) => v.resourceId === rid && v.startAt < h + HOUR && v.endAt > h);
        const gone = step.gone.filter((g) => g.resourceId === rid && inCell(g.startAt, h));
        const waits = step.waits.filter((w) => w.resourceId === rid && w.startAt === h);
        const offer = step.offers.find((o) => o.resourceId === rid && inCell(o.startAt, h));
        const focus = step.focus.resourceId === rid && inCell(step.focus.startAt, h);
        const label = [
          `${name} ${fmtTime(h)}`,
          block ? `${block.who} 손님 ${KIND_LABEL[block.kind]}${block.checkedIn ? ' 체크인' : ''}` : vac ? `공실, ${VAC_STAGE[vac.stage] ?? STAGE_LABEL[vac.stage] ?? vac.stage}` : '빈 칸',
          ...gone.map((g) => `${g.who} 손님 ${GONE_LABEL[g.why]}`),
          ...waits.map((w) => `${w.who} 손님 ${w.rank}순위 대기`),
          offer ? `${offer.who} 손님에게 ${offer.pull ? '당김 제안' : '자리 안내'} 문자` : '',
        ].filter(Boolean).join(', ');
        return (
          <div
            key={h}
            aria-label={label}
            role="img"
            className={`relative grid min-h-[5.5rem] content-start gap-1 rounded-xl p-1.5 transition-[box-shadow,background-color] duration-300 ${
              vac && !covered ? 'border-2 border-dashed border-orange-400 bg-orange-50/70' : 'bg-stone-50 ring-1 ring-stone-200/80'
            } ${focus ? 'shadow-[0_0_0_3px_rgba(13,148,136,0.35)]' : ''}`}
          >
            {block && (
              <motion.div layoutId={`who-${block.who}`} className={`flex items-center gap-1 rounded-lg px-1.5 py-1 shadow-sm ${KIND_CLS[block.kind]}`}>
                <span className="grid size-5 shrink-0 place-items-center rounded-full bg-white/25 text-[11px] font-bold">{block.who}</span>
                <span className="min-w-0 truncate text-[11px] font-semibold">
                  {block.startAt !== h && <span className="tabular-nums">{fmtTime(block.startAt)} </span>}
                  {KIND_LABEL[block.kind]}
                </span>
                {block.checkedIn && <CheckCircle2 className="ml-auto size-3.5 shrink-0" aria-hidden />}
              </motion.div>
            )}
            {vac && !block && (
              <motion.p initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} className="text-[11px] leading-tight font-bold text-orange-700">
                {vac.startAt > h && <span className="tabular-nums">{fmtTime(vac.startAt)}~ </span>}공실
                <span className="block font-medium text-orange-600">{VAC_STAGE[vac.stage] ?? STAGE_LABEL[vac.stage] ?? vac.stage}</span>
              </motion.p>
            )}
            {gone.map((g) => (
              <span key={`${g.who}-${g.why}`} className={`w-fit text-[10px] leading-tight font-semibold line-through decoration-1 ${g.why === 'NO_SHOW' ? 'text-rose-600' : 'text-stone-400'}`}>
                {g.who} {GONE_LABEL[g.why]}
              </span>
            ))}
            <AnimatePresence initial={false}>
              {waits.map((w) => (
                <motion.span
                  key={`${w.who}-${w.rank}`}
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, transition: { duration: 0.12 } }}
                  className={`inline-flex w-fit items-center gap-1 rounded-md bg-white px-1 py-0.5 text-[10px] font-bold ring-1 ${w.rank === 1 ? 'text-teal-800 ring-teal-200' : 'text-orange-800 ring-orange-200'}`}
                >
                  {w.who} · {w.rank}순위
                </motion.span>
              ))}
            </AnimatePresence>
            <AnimatePresence>
              {offer && (
                <motion.span
                  initial={{ opacity: 0, scale: 0.6 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.6 }}
                  className={`absolute -top-2 -right-1.5 inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[10px] font-bold text-white shadow ${offer.pull ? 'bg-sky-700' : 'bg-orange-600'}`}
                >
                  <MessageSquareText className="size-3" aria-hidden />
                  {offer.who}
                </motion.span>
              )}
            </AnimatePresence>
          </div>
        );
      })}
    </>
  );
}

function Legend() {
  const items: [string, string][] = [
    ['bg-teal-600', '예약'],
    ['bg-teal-800', '대기로 채움'],
    ['bg-sky-700', '당김'],
    ['bg-amber-400', '타임딜'],
  ];
  return (
    <ul className="flex flex-wrap justify-end gap-x-3 gap-y-1 text-[11px] text-stone-600" aria-label="범례">
      {items.map(([cls, l]) => (
        <li key={l} className="flex items-center gap-1"><span className={`size-2.5 rounded-sm ${cls}`} />{l}</li>
      ))}
      <li className="flex items-center gap-1"><span className="size-2.5 rounded-sm border-2 border-dashed border-orange-400" />공실</li>
      <li className="flex items-center gap-1"><span className="size-2.5 rounded-full bg-orange-600" />안내 문자</li>
      <li className="flex items-center gap-1"><CheckCircle2 className="size-3 text-stone-500" aria-hidden />체크인</li>
    </ul>
  );
}

function Avatar({ letter, active, size = 'md' }: { letter: Letter; active?: boolean; size?: 'md' | 'lg' }) {
  return (
    <span
      className={`grid shrink-0 place-items-center rounded-full font-bold transition-[box-shadow,background-color] duration-300 ${size === 'lg' ? 'size-11 text-base' : 'size-8 text-sm'} ${
        active ? 'bg-teal-700 text-white shadow-[0_0_0_3px_rgba(13,148,136,0.25)]' : 'bg-stone-200 text-stone-700'
      }`}
      aria-hidden
    >
      {letter}
    </span>
  );
}

function PanelIcon({ panel }: { panel: PanelKey }) {
  const Icon = PANEL_ICON[panel];
  return (
    <span className="grid size-11 shrink-0 place-items-center rounded-full bg-teal-700 text-white shadow-[0_0_0_3px_rgba(13,148,136,0.25)]" aria-hidden>
      <Icon className="size-5" />
    </span>
  );
}

function Kpi({ Icon, label, value, tone }: { Icon: typeof Sparkles; label: string; value: string; tone: string }) {
  return (
    <div className={`${card} flex items-center gap-3 p-3`}>
      <span className={`grid size-9 shrink-0 place-items-center rounded-xl ${tone}`}>
        <Icon className="size-[18px]" aria-hidden />
      </span>
      <div className="min-w-0">
        <p className="truncate text-xs text-stone-500">{label}</p>
        <motion.p key={value} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} className="truncate text-lg leading-tight font-bold">
          {value}
        </motion.p>
      </div>
    </div>
  );
}

function Chip({ children, strong }: { children: ReactNode; strong?: boolean }) {
  return <span className={`rounded-full px-2.5 py-1 tabular-nums ${strong ? 'bg-teal-50 font-semibold text-teal-900' : 'bg-stone-100'}`}>{children}</span>;
}

const SMS_TONE: Record<string, { box: string; dot: string; tag: string }> = {
  OFFER: { box: 'bg-orange-50 ring-orange-200', dot: 'bg-orange-600 text-white', tag: 'bg-orange-600 text-white' },
  RECONFIRM: { box: 'bg-amber-50 ring-amber-200', dot: 'bg-amber-500 text-amber-950', tag: 'bg-amber-500 text-amber-950' },
  NOSHOW: { box: 'bg-rose-50 ring-rose-200', dot: 'bg-rose-600 text-white', tag: 'bg-rose-600 text-white' },
};
const SMS_PLAIN = { box: 'bg-stone-50 ring-stone-200/80', dot: 'bg-stone-300 text-stone-700', tag: 'bg-white text-stone-600 ring-1 ring-stone-200' };

function Sms({ m, fresh, name }: { m: StorySms; fresh: boolean; name: string }) {
  const t = SMS_TONE[m.kind] ?? SMS_PLAIN;
  return (
    <motion.li layout initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className={`rounded-2xl rounded-tl-md p-3 text-xs ring-1 ${t.box} ${fresh ? '' : 'opacity-70'}`}>
      <p className="flex items-center gap-1.5 font-semibold">
        <span className={`grid size-5 place-items-center rounded-full text-[10px] font-bold ${t.dot}`}>{m.to}</span>
        {name}
        <span className={`ml-auto rounded px-1.5 py-0.5 text-[10px] font-bold ${t.tag}`}>{SMS_KIND[m.kind] ?? m.kind}</span>
      </p>
      <p className="mt-1 line-clamp-3 text-pretty whitespace-pre-line text-stone-600">{m.body}</p>
    </motion.li>
  );
}
