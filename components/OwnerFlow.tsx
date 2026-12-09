'use client';
// 사장님 "한눈에 보는 흐름" 재생기: 서버가 실제 엔진으로 만든 스냅샷(OwnerStory)을 단계별로 보여 준다.
// 같은 손님 블록은 layoutId로 이어져 있어 D 손님이 C룸 → A룸으로 옮겨 가는 모습이 그대로 보인다.
// 오른쪽 손님 휴대폰이 장면을 넘기다가 손님이 버튼을 누른 순간(완료 장면)에 사장님 시간표가 함께 바뀐다.
import { AnimatePresence, LayoutGroup, MotionConfig, motion } from 'framer-motion';
import { CalendarCheck2, CalendarX2, ChevronLeft, ChevronRight, Hourglass, MessageSquareText, Pause, Play, RotateCcw, Sparkles } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { CustomerPhone } from './CustomerPhone';
import { HOUR } from '@/lib/engine';
import { STAGE_LABEL, fmtTime } from '@/lib/format';
import type { Letter, OwnerStory, StorySms } from '@/lib/service/story';

const SCENE_MS = 1700;
const HOLD_MS = 1500;
const SMS_KIND: Record<string, string> = { CONFIRM: '예약 확정', WAITLIST: '대기 등록', OFFER: '자리 안내', CANCEL: '취소' };
const SCENE_LABEL: Record<string, string> = { grid: '시간표', book: '예약 시트', wait: '대기 시트', me: '내 예약', sms: '문자 받음', offer: '자리 안내 링크', done: '완료' };
const VAC_STAGE: Record<string, string> = { RANK1: '1순위 대기자 안내 중', RANK2: '2순위 대기자 안내 중', PULL: '당김 안내 중', TIMEDEAL: '타임딜' };

export function OwnerFlow({ story }: { story: OwnerStory }) {
  const [i, setI] = useState(0);
  const [sc, setSc] = useState(0);
  const [playing, setPlaying] = useState(false);
  const last = story.steps.length - 1;
  const step = story.steps[i];
  const scenes = step.scenes;
  const commitAt = Math.max(0, scenes.findIndex((x) => x.kind === 'done'));
  const committed = sc >= commitAt;
  // 손님이 버튼을 누르기 전에는 직전 단계 시간표를 보여 준다
  const empty = useMemo(() => ({ ...story.steps[0], blocks: [], waits: [], vacancies: [], offers: [], sms: [], kpi: { booked: 0, waiting: 0, open: 0, filled: 0, billable: 0, fee: 0 } }), [story]);
  const s = committed ? step : { ...(story.steps[i - 1] ?? empty), focus: step.focus, actor: step.actor };

  // 단계 안의 휴대폰 장면 자동 넘김
  useEffect(() => {
    if (sc >= scenes.length - 1) return;
    const t = setTimeout(() => setSc((x) => x + 1), SCENE_MS);
    return () => clearTimeout(t);
  }, [sc, scenes.length, i]);

  // 자동 재생: 마지막 장면을 잠깐 보여 준 뒤 다음 단계
  useEffect(() => {
    if (!playing) return;
    if (sc < scenes.length - 1) return;
    if (i >= last) {
      setPlaying(false);
      return;
    }
    const t = setTimeout(() => {
      setI((x) => Math.min(last, x + 1));
      setSc(0);
    }, HOLD_MS);
    return () => clearTimeout(t);
  }, [playing, sc, scenes.length, i, last]);

  const hours = useMemo(() => Array.from({ length: Math.round((story.to - story.from) / HOUR) }, (_, k) => story.from + k * HOUR), [story]);
  const sms = useMemo(
    () => story.steps.slice(0, committed ? i + 1 : i).flatMap((st, si) => st.sms.map((m, mi) => ({ ...m, key: `${si}-${mi}`, fresh: si === i }))).reverse(),
    [story, i, committed],
  );
  const roomName = (id: number) => story.resources.find((r) => r.id === id)?.name ?? '';

  const go = (n: number) => {
    setPlaying(false);
    setI(Math.max(0, Math.min(last, n)));
    setSc(0);
  };
  const scene = scenes[Math.min(sc, scenes.length - 1)];
  const atEnd = i === last && sc >= scenes.length - 1;
  const who = story.cast.find((c) => c.letter === scene.who)!;

  return (
    <MotionConfig reducedMotion="user" transition={{ type: 'spring', damping: 30, stiffness: 260 }}>
      {/* 재생 컨트롤 */}
      <div className="sticky top-0 z-10 -mx-4 mt-4 border-b border-stone-200/70 bg-stone-50/90 px-4 py-3 backdrop-blur sm:top-10">
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => go(i - 1)} disabled={i === 0} className={ctl} aria-label="이전 단계">
            <ChevronLeft className="size-5" aria-hidden />
          </button>
          <button
            type="button"
            onClick={() => (i === last && sc >= scenes.length - 1 ? (setI(0), setSc(0), setPlaying(true)) : setPlaying((p) => !p))}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-teal-700 px-4 text-sm font-semibold text-white shadow-sm transition-[background-color,transform] duration-150 hover:bg-teal-800 active:scale-[0.97]"
          >
            {atEnd ? <RotateCcw className="size-4" aria-hidden /> : playing ? <Pause className="size-4" aria-hidden /> : <Play className="size-4" aria-hidden />}
            {atEnd ? '처음부터' : playing ? '일시정지' : '자동 재생'}
          </button>
          <button type="button" onClick={() => go(i + 1)} disabled={i === last} className={ctl} aria-label="다음 단계">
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
          <span className="w-10 shrink-0 text-right text-xs font-semibold text-stone-500 tabular-nums">{i + 1}/{last + 1}</span>
        </div>
      </div>

      {/* 지금 일어난 일 */}
      <AnimatePresence mode="wait" initial={false}>
        <motion.section
          key={step.key}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -4, transition: { duration: 0.12 } }}
          className="mt-4 flex gap-3 rounded-2xl bg-white p-4 shadow-[0_1px_2px_rgba(28,25,23,0.05),0_8px_24px_-16px_rgba(28,25,23,0.18)] ring-1 ring-stone-200/70"
          aria-live="polite"
        >
          <Avatar letter={step.actor} size="lg" active />
          <div className="min-w-0">
            <p className="text-xs font-semibold text-teal-700">{i + 1}단계</p>
            <h2 className="text-base font-bold tracking-tight text-pretty">{step.title}</h2>
            <p className="mt-1 text-sm text-pretty text-stone-600">{step.owner}</p>
          </div>
        </motion.section>
      </AnimatePresence>

      <div className="mt-4 grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_19rem]">
        <div className="grid content-start gap-4">
          {/* 시간표 */}
          <section className={card} aria-label={`${story.storeName} 시간표`}>
            <div className="flex items-center justify-between gap-2 px-4 pt-4">
              <h3 className="text-sm font-bold">{story.storeName} · 오늘</h3>
              <Legend />
            </div>
            <LayoutGroup>
              <div className="grid gap-1.5 p-3 sm:p-4" style={{ gridTemplateColumns: `3.25rem repeat(${hours.length}, minmax(0, 1fr))` }}>
                <span />
                {hours.map((h) => (
                  <span key={h} className="pb-1 text-center text-xs font-semibold text-stone-500 tabular-nums">{fmtTime(h)}</span>
                ))}
                {story.resources.map((r) => (
                  <Row key={r.id} rid={r.id} name={r.name} hours={hours} step={s} />
                ))}
              </div>
            </LayoutGroup>
          </section>

          {/* 숫자 */}
          <section className="grid grid-cols-2 gap-3 sm:grid-cols-4" aria-label="지금 상태">
            <Kpi Icon={CalendarCheck2} label="예약" value={s.kpi.booked} tone="text-teal-700 bg-teal-50" />
            <Kpi Icon={Hourglass} label="대기 손님" value={s.kpi.waiting} tone="text-stone-600 bg-stone-100" />
            <Kpi Icon={CalendarX2} label="열린 공실" value={s.kpi.open} tone="text-orange-600 bg-orange-50" />
            <Kpi Icon={Sparkles} label="다시 채움" value={s.kpi.filled} tone="text-teal-700 bg-teal-50" />
            <p className={`${card} col-span-2 px-3 py-2.5 text-xs text-stone-600 sm:col-span-4`} aria-label="칸칸 요금">
              <span className="font-semibold text-stone-900">칸칸 요금 대상 {s.kpi.billable}건 · {s.kpi.fee.toLocaleString('ko-KR')}원</span>
              {s.kpi.filled > s.kpi.billable && <> · 다시 채운 {s.kpi.filled}칸 중 예약을 옮긴 {s.kpi.filled - s.kpi.billable}건은 예약 수가 늘지 않아 0원</>}
              {s.kpi.billable > 0 && <> · 손님이 이용을 마쳐야 청구</>}
            </p>
          </section>
        </div>

        {/* 손님 휴대폰: 사장님 화면과 같은 순간 */}
        <aside className="lg:sticky lg:top-28 lg:col-start-2 lg:row-span-2 lg:row-start-1" aria-label="손님 휴대폰 화면">
          <div className="mb-2 flex items-center justify-center gap-2 text-sm">
            <Avatar letter={scene.who} active />
            <p>
              <b>{who.name}</b> <span className="text-stone-500">손님 휴대폰</span>
            </p>
          </div>
          <CustomerPhone story={story} scene={scene} sceneKey={`${i}-${sc}`} now={step.now} />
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
          <p className="mt-1 text-center text-xs text-stone-500">{committed ? '손님이 누른 결과가 왼쪽 사장님 화면에 바로 반영돼요' : '손님이 화면을 누르는 중…'}</p>
        </aside>

        <div className="grid content-start gap-4 sm:grid-cols-2 lg:col-start-1">
          {/* 손님별 상태 */}
          <section className={`${card} p-4`} aria-label="손님">
            <h3 className="text-sm font-bold">손님</h3>
            <ul className="mt-3 grid gap-2.5">
              {story.cast.map((c) => {
                const seen = story.steps.slice(0, committed ? i + 1 : i).some((st) => st.actor === c.letter);
                const b = s.blocks.find((x) => x.who === c.letter);
                const ws = s.waits.filter((w) => w.who === c.letter);
                const off = s.offers.find((o) => o.who === c.letter);
                return (
                  <li key={c.letter} className={`flex items-start gap-2.5 transition-opacity duration-300 ${seen ? '' : 'opacity-35'}`}>
                    <Avatar letter={c.letter} active={step.actor === c.letter} />
                    <div className="min-w-0 text-sm">
                      <p className="font-semibold">{c.name}</p>
                      <p className="text-xs text-pretty text-stone-500 tabular-nums">
                        {!seen && '아직 예약 전'}
                        {seen && b && (
                          <span className="text-stone-700">
                            {roomName(b.resourceId)} {fmtTime(b.startAt)} 예약{b.moved ? ' (대기로 옮겨옴)' : ''}
                          </span>
                        )}
                        {seen && !b && ws.length === 0 && '예약 취소함'}
                        {ws.map((w) => (
                          <span key={`${w.rank}-${w.resourceId}`} className="block">
                            {w.rank}순위 대기: {roomName(w.resourceId)} {fmtTime(w.startAt)}
                            {w.sourceResourceId != null && w.sourceStartAt != null && (
                              <span> (자리 나면 {roomName(w.sourceResourceId)} {fmtTime(w.sourceStartAt)}에서 옮김)</span>
                            )}
                          </span>
                        ))}
                        {off && <span className="block font-semibold text-orange-700">자리 안내 문자 받음 · {fmtTime(off.expiresAt)}까지 확정 가능</span>}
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
            <ul className="mt-3 grid max-h-[26rem] gap-2 overflow-y-auto overscroll-contain pr-1">
              <AnimatePresence initial={false}>
                {sms.map((m) => (
                  <Sms key={m.key} m={m} fresh={m.fresh} name={story.cast.find((c) => c.letter === m.to)?.name ?? ''} />
                ))}
              </AnimatePresence>
            </ul>
          </section>
        </div>
      </div>
    </MotionConfig>
  );
}

const card = 'rounded-[20px] bg-white shadow-[0_1px_2px_rgba(28,25,23,0.05),0_8px_24px_-16px_rgba(28,25,23,0.18)] ring-1 ring-stone-200/70';
const ctl = 'grid size-11 shrink-0 place-items-center rounded-xl bg-white text-stone-700 ring-1 ring-stone-200 transition-[background-color,transform] duration-150 hover:bg-stone-100 active:scale-[0.97] disabled:opacity-40';

type Step = OwnerStory['steps'][number];

function Row({ rid, name, hours, step }: { rid: number; name: string; hours: number[]; step: Step }) {
  return (
    <>
      <span className="flex items-center text-xs font-bold text-stone-700">{name}</span>
      {hours.map((h) => {
        const block = step.blocks.find((b) => b.resourceId === rid && b.startAt === h);
        const vac = step.vacancies.find((v) => v.resourceId === rid && v.startAt <= h && v.endAt > h);
        const waits = step.waits.filter((w) => w.resourceId === rid && w.startAt === h);
        const offer = step.offers.find((o) => o.resourceId === rid && o.startAt === h);
        const focus = step.focus.resourceId === rid && step.focus.startAt === h;
        const label = [
          `${name} ${fmtTime(h)}`,
          block ? `${block.who} 손님 예약` : vac ? `공실, ${STAGE_LABEL[vac.stage] ?? vac.stage}` : '빈 칸',
          ...waits.map((w) => `${w.who} 손님 ${w.rank}순위 대기`),
          offer ? `${offer.who} 손님에게 자리 안내 문자` : '',
        ].filter(Boolean).join(', ');
        return (
          <div
            key={h}
            aria-label={label}
            role="img"
            className={`relative grid min-h-[5.25rem] content-start gap-1 rounded-xl p-1.5 transition-[box-shadow,background-color] duration-300 ${
              vac ? 'bg-orange-50/70 border-2 border-dashed border-orange-400' : 'bg-stone-50 ring-1 ring-stone-200/80'
            } ${focus ? 'shadow-[0_0_0_3px_rgba(13,148,136,0.35)]' : ''}`}
          >
            {block && (
              <motion.div
                layoutId={`who-${block.who}`}
                className={`flex items-center gap-1.5 rounded-lg px-1.5 py-1 text-white shadow-sm ${block.moved ? 'bg-teal-800' : 'bg-teal-600'}`}
              >
                <span className="grid size-5 shrink-0 place-items-center rounded-full bg-white/20 text-[11px] font-bold">{block.who}</span>
                <span className="truncate text-[11px] font-semibold">{block.moved ? '옮겨옴' : '예약'}</span>
              </motion.div>
            )}
            {vac && !block && (
              <motion.p initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} className="text-[11px] leading-tight font-bold text-orange-700">
                공실
                <span className="block font-medium text-orange-600">{VAC_STAGE[vac.stage] ?? STAGE_LABEL[vac.stage] ?? vac.stage}</span>
              </motion.p>
            )}
            <AnimatePresence initial={false}>
              {waits.map((w) => (
                <motion.span
                  key={`${w.who}-${w.rank}`}
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, transition: { duration: 0.12 } }}
                  className={`inline-flex w-fit items-center gap-1 rounded-md px-1 py-0.5 text-[10px] font-bold ring-1 ${
                    w.rank === 1 ? 'bg-white text-teal-800 ring-teal-200' : 'bg-white text-orange-800 ring-orange-200'
                  }`}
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
                  className="absolute -top-2 -right-1.5 inline-flex items-center gap-0.5 rounded-full bg-orange-600 px-1.5 py-0.5 text-[10px] font-bold text-white shadow"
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
  return (
    <ul className="flex flex-wrap justify-end gap-x-3 gap-y-1 text-[11px] text-stone-600" aria-label="범례">
      <li className="flex items-center gap-1"><span className="size-2.5 rounded-sm bg-teal-600" />예약</li>
      <li className="flex items-center gap-1"><span className="size-2.5 rounded-sm bg-teal-800" />대기로 옮겨옴</li>
      <li className="flex items-center gap-1"><span className="size-2.5 rounded-sm border-2 border-dashed border-orange-400" />공실</li>
      <li className="flex items-center gap-1"><span className="size-2.5 rounded-full bg-orange-600" />안내 문자</li>
    </ul>
  );
}

function Avatar({ letter, active, size = 'md' }: { letter: Letter; active?: boolean; size?: 'md' | 'lg' }) {
  return (
    <span
      className={`grid shrink-0 place-items-center rounded-full font-bold transition-[box-shadow,background-color] duration-300 ${
        size === 'lg' ? 'size-11 text-base' : 'size-8 text-sm'
      } ${active ? 'bg-teal-700 text-white shadow-[0_0_0_3px_rgba(13,148,136,0.25)]' : 'bg-stone-200 text-stone-700'}`}
      aria-hidden
    >
      {letter}
    </span>
  );
}

function Kpi({ Icon, label, value, tone }: { Icon: typeof Sparkles; label: string; value: number; tone: string }) {
  return (
    <div className={`${card} flex items-center gap-3 p-3`}>
      <span className={`grid size-9 shrink-0 place-items-center rounded-xl ${tone}`}>
        <Icon className="size-[18px]" aria-hidden />
      </span>
      <div className="min-w-0">
        <p className="truncate text-xs text-stone-500">{label}</p>
        <motion.p key={value} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} className="text-lg leading-tight font-bold tabular-nums">
          {value}
        </motion.p>
      </div>
    </div>
  );
}

function Sms({ m, fresh, name }: { m: StorySms; fresh: boolean; name: string }) {
  const offer = m.kind === 'OFFER';
  return (
    <motion.li
      layout
      initial={{ opacity: 0, y: -8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0 }}
      className={`rounded-2xl rounded-tl-md p-3 text-xs ring-1 ${offer ? 'bg-orange-50 ring-orange-200' : 'bg-stone-50 ring-stone-200/80'} ${fresh ? '' : 'opacity-70'}`}
    >
      <p className="flex items-center gap-1.5 font-semibold">
        <span className={`grid size-5 place-items-center rounded-full text-[10px] font-bold ${offer ? 'bg-orange-600 text-white' : 'bg-stone-300 text-stone-700'}`}>{m.to}</span>
        {name}
        <span className={`ml-auto rounded px-1.5 py-0.5 text-[10px] font-bold ${offer ? 'bg-orange-600 text-white' : 'bg-white text-stone-600 ring-1 ring-stone-200'}`}>
          {SMS_KIND[m.kind] ?? m.kind}
        </span>
      </p>
      <p className="mt-1 line-clamp-3 text-pretty text-stone-600">{m.body}</p>
    </motion.li>
  );
}
