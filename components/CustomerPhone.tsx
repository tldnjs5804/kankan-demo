'use client';
// /owner/flow 오른쪽 "손님 휴대폰": 사장님 시간표가 바뀌는 그 순간 손님 쪽에서 무엇을 눌렀는지를 같이 보여 준다.
// 실제 고객 화면(BookingBoard·/me·/offer·/reconfirm·/deals·/checkin)을 축소해 다시 그린 읽기 전용 모형이며, 장면(Scene)은 서버 스토리에서 온다.
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowDown, Bell, CalendarCheck2, CheckCircle2, ChevronLeft, Info, MessageSquareText, QrCode, Signal, Tag, Wifi, Zap } from 'lucide-react';
import type { ReactNode } from 'react';
import { HOUR } from '@/lib/engine';
import { fmtEnd, fmtTime } from '@/lib/format';
import type { Letter, OwnerStory, Scene, SlotRef } from '@/lib/service/story';

type Ctx = { story: OwnerStory; nameOf: (l: Letter) => string; room: (id: number) => string };

export function CustomerPhone({ story, scene, sceneKey, now }: { story: OwnerStory; scene: Scene; sceneKey: string; now: number }) {
  const ctx: Ctx = {
    story,
    nameOf: (l) => story.cast.find((c) => c.letter === l)?.name ?? l,
    room: (id) => story.resources.find((r) => r.id === id)?.name ?? '',
  };
  return (
    <div className="mx-auto w-[17.5rem] shrink-0 rounded-[2.6rem] bg-stone-900 p-2 shadow-[0_24px_48px_-24px_rgba(28,25,23,0.55)] ring-1 ring-stone-700">
      <div className="relative h-[33rem] overflow-hidden rounded-[2.1rem] bg-stone-50">
        {/* 상태 바 */}
        <div className="flex h-9 items-center justify-between px-5 text-[11px] font-semibold text-stone-800">
          <span className="tabular-nums">{fmtTime(now)}</span>
          <span className="absolute left-1/2 top-2 h-5 w-20 -translate-x-1/2 rounded-full bg-stone-900" aria-hidden />
          <span className="flex items-center gap-1" aria-hidden>
            <Signal className="size-3" />
            <Wifi className="size-3" />
          </span>
        </div>
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={sceneKey}
            initial={{ opacity: 0, x: 18 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -18, transition: { duration: 0.14 } }}
            transition={{ duration: 0.22, ease: 'easeOut' }}
            className="absolute inset-x-0 top-9 bottom-0"
          >
            <Screen scene={scene} ctx={ctx} />
          </motion.div>
        </AnimatePresence>
      </div>
    </div>
  );
}

const SMS_TONE = {
  offer: { link: 'kankan.kr/offer/…', foot: '다른 사람에게 동시에 보내지 않아요', cls: 'bg-orange-50 text-orange-800' },
  reconfirm: { link: 'kankan.kr/reconfirm/…', foot: '답이 없으면 마감 시각에 자동 취소돼요', cls: 'bg-amber-50 text-amber-900' },
  cancel: { link: null, foot: '비운 자리는 바로 다른 손님에게 안내돼요', cls: 'bg-stone-100 text-stone-700' },
  noshow: { link: null, foot: '노쇼가 기록됐어요 · 누적되면 예약이 제한돼요', cls: 'bg-rose-50 text-rose-800' },
} as const;

function Screen({ scene, ctx }: { scene: Scene; ctx: Ctx }) {
  switch (scene.kind) {
    case 'grid':
      return <Grid scene={scene} ctx={ctx} />;
    case 'book':
      return (
        <WithSheet under={<Grid scene={{ who: scene.who, kind: 'grid', intent: 'book', focus: scene, taken: [] }} ctx={ctx} dim />}>
          <SheetHead eyebrow={scene.rank2 ? '예약 + 2순위 대기' : '예약'} slot={scene} ctx={ctx} tone="teal" />
          <Fields who={scene.who} ctx={ctx} />
          {scene.rank2 && (
            <div className="mt-2.5 rounded-xl bg-stone-50 p-2 ring-1 ring-stone-200">
              <p className="flex items-center gap-1 text-[10px] font-semibold text-stone-700">
                <Bell className="size-3" aria-hidden />더 원하는 시간에 대기 걸기
                <span className="ml-auto h-3.5 w-6 rounded-full bg-teal-600 p-0.5"><span className="block size-2.5 translate-x-2.5 rounded-full bg-white" /></span>
              </p>
              <Rank n={1} tone="teal">{slotText(scene, ctx)} · 지금 예약</Rank>
              <Rank n={2} tone="orange">{slotText(scene.rank2, ctx)}</Rank>
            </div>
          )}
          <Press>{scene.rank2 ? '예약하고 대기 걸기' : '예약 확정'}</Press>
        </WithSheet>
      );
    case 'wait':
      return (
        <WithSheet under={<Grid scene={{ who: scene.who, kind: 'grid', intent: 'wait', focus: scene, taken: [scene] }} ctx={ctx} dim />}>
          <SheetHead eyebrow="1순위 대기" slot={scene} ctx={ctx} tone="stone" />
          <p className="mt-2 flex gap-1 rounded-lg bg-stone-50 p-2 text-[10px] text-pretty text-stone-600">
            <Info className="mt-px size-3 shrink-0" aria-hidden />지금은 차 있어요. 자리가 나면 문자로 알려드리고, 링크를 누르면 바로 예약돼요.
          </p>
          <Fields who={scene.who} ctx={ctx} />
          <Press>1순위 대기 등록</Press>
        </WithSheet>
      );
    case 'me':
      return (
        <Page title="내 예약" ctx={ctx} who={scene.who}>
          <div className="rounded-2xl bg-white p-3 shadow-sm ring-1 ring-stone-200">
            <p className="flex items-center justify-between text-xs font-bold tabular-nums">
              {slotText(scene, ctx)}
              <span className="rounded-md bg-teal-50 px-1.5 py-0.5 text-[10px] text-teal-800">예약</span>
            </p>
            <p className="mt-0.5 text-[10px] text-stone-500">1시간 · 확정</p>
            <div className="mt-2.5 flex gap-1.5">
              <span className="rounded-lg bg-stone-100 px-2 py-1.5 text-[10px] font-semibold text-stone-600">변경 대기</span>
              <Press inline tone="danger">예약 취소</Press>
            </div>
          </div>
        </Page>
      );
    case 'sms': {
      const t = SMS_TONE[scene.tone];
      return (
        <div className="flex h-full flex-col">
          <div className="flex items-center gap-2 border-b border-stone-200 bg-white px-3 py-2">
            <ChevronLeft className="size-4 text-stone-400" aria-hidden />
            <span className="grid size-7 place-items-center rounded-full bg-teal-700 text-[10px] font-bold text-white">칸</span>
            <span className="text-xs font-semibold">{ctx.story.storeName}</span>
            <span className="ml-auto text-[10px] text-stone-500">{ctx.nameOf(scene.who)}님</span>
          </div>
          <div className="flex-1 p-3">
            <motion.div
              initial={{ opacity: 0, y: 10, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={{ delay: 0.15, type: 'spring', damping: 22, stiffness: 300 }}
              className="max-w-[92%] rounded-2xl rounded-tl-md bg-white p-2.5 text-[11px] leading-snug text-pretty whitespace-pre-line text-stone-800 shadow-sm ring-1 ring-stone-200"
            >
              {scene.body}
              {t.link && <span className="mt-1 block font-semibold text-teal-700 underline">{t.link}</span>}
            </motion.div>
            <p className="mt-1 text-[9px] text-stone-400">방금</p>
          </div>
          <p className={`flex items-center justify-center gap-1 px-2 py-2 text-center text-[10px] font-semibold ${t.cls}`}>
            <MessageSquareText className="size-3 shrink-0" aria-hidden />
            {t.foot}
          </p>
        </div>
      );
    }
    case 'offer':
      return (
        <Page title="자리가 났어요" ctx={ctx} who={scene.who}>
          <div className="rounded-2xl bg-white p-3 text-center shadow-sm ring-1 ring-orange-200">
            <p className="text-[10px] font-semibold text-orange-700">{fmtTime(scene.expiresAt)}까지 확정하면 내 자리</p>
            <p className="mt-1 text-sm font-bold tabular-nums">{slotText(scene, ctx)}</p>
            {scene.from && (
              <p className="mt-1.5 rounded-lg bg-stone-50 px-2 py-1 text-[10px] text-pretty text-stone-600">
                기존 {slotText(scene.from, ctx)} 예약은 확정하는 순간 자동으로 취소돼요
              </p>
            )}
          </div>
          <Press>{scene.from ? '변경 확정' : '예약 확정'}</Press>
          <p className="mt-2 text-center text-[10px] text-stone-400">로그인·앱 설치 없이 링크 한 번</p>
        </Page>
      );
    case 'reconfirm':
      return (
        <Page title="오늘 오시나요?" ctx={ctx} who={scene.who}>
          <div className="rounded-2xl bg-white p-3 text-center shadow-sm ring-1 ring-amber-200">
            <p className="text-sm font-bold tabular-nums">{slotText(scene, ctx)}</p>
            <p className="mt-1 text-[10px] font-semibold text-amber-800">{fmtTime(scene.deadline)}까지 응답이 없으면 자동 취소돼요</p>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-1.5">
            {scene.answer === 'YES' ? <Press inline>갈게요</Press> : <span className="rounded-xl bg-teal-700 py-2 text-center text-[11px] font-semibold text-white">갈게요</span>}
            <span className="rounded-xl bg-white py-2 text-center text-[11px] font-semibold text-stone-700 ring-1 ring-stone-200">취소할게요</span>
          </div>
          {scene.answer === null && (
            <motion.p
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ delay: 0.6 }}
              className="mt-4 rounded-xl bg-stone-100 px-3 py-2 text-center text-[10px] text-pretty text-stone-600"
            >
              {ctx.nameOf(scene.who)}님은 이 문자를 열지 않았어요…
            </motion.p>
          )}
        </Page>
      );
    case 'pull':
      return (
        <Page title="더 일찍 오실래요?" ctx={ctx} who={scene.who}>
          <div className="rounded-2xl bg-white p-3 text-center shadow-sm ring-1 ring-sky-200">
            <p className="text-[10px] font-semibold text-sky-800">{fmtTime(scene.expiresAt)}까지 확정 가능</p>
            <p className="mt-1 text-[11px] text-stone-400 line-through tabular-nums">{slotText(scene.from, ctx)}</p>
            <ArrowDown className="mx-auto my-0.5 size-3.5 text-sky-700" aria-hidden />
            <p className="text-sm font-bold tabular-nums">{slotText(scene, ctx)}</p>
            {scene.discountPct > 0 && (
              <p className="mt-2 inline-flex items-center gap-1 rounded-full bg-sky-50 px-2 py-0.5 text-[10px] font-bold text-sky-800">
                <Tag className="size-3" aria-hidden />현장에서 {scene.discountPct}% 할인
              </p>
            )}
          </div>
          <Press>앞당기기 확정</Press>
          <p className="mt-2 text-center text-[10px] text-pretty text-stone-400">원래 예약은 확정하는 순간 자동으로 옮겨져요</p>
        </Page>
      );
    case 'deal': {
      const hours = (scene.endAt - scene.startAt) / HOUR;
      const price = Math.round((ctx.story.hourlyPrice * hours * (100 - scene.discountPct)) / 100 / 100) * 100;
      return (
        <Page title="오늘 타임딜" ctx={ctx} who={scene.who}>
          <p className="mb-2 flex items-center gap-1 text-[10px] text-stone-500">
            <Zap className="size-3 text-amber-600" aria-hidden />예약 페이지 맨 위에 뜨는 지금 바로 이용 가능한 칸
          </p>
          <div className="rounded-2xl bg-white p-3 shadow-sm ring-1 ring-amber-300">
            <p className="flex items-center justify-between text-xs font-bold tabular-nums">
              {slotText(scene, ctx)}
              <span className="rounded-md bg-amber-100 px-1.5 py-0.5 text-[10px] text-amber-900">타임딜</span>
            </p>
            <p className="mt-1 text-[11px] text-stone-600">
              {price.toLocaleString('ko-KR')}원{scene.discountPct > 0 && <> · {scene.discountPct}% 할인</>}
            </p>
            <Press>바로 예약</Press>
          </div>
        </Page>
      );
    }
    case 'qr':
      return (
        <Page title="매장 QR로 체크인" ctx={ctx} who={scene.who}>
          <div className="relative mx-auto grid size-36 place-items-center rounded-2xl bg-stone-900">
            <FakeQr />
            {['top-2 left-2 border-t-2 border-l-2', 'top-2 right-2 border-t-2 border-r-2', 'bottom-2 left-2 border-b-2 border-l-2', 'bottom-2 right-2 border-b-2 border-r-2'].map((c) => (
              <span key={c} className={`absolute size-5 rounded-sm border-teal-300 ${c}`} aria-hidden />
            ))}
            <motion.span
              aria-hidden
              className="absolute inset-x-4 h-0.5 rounded bg-teal-300/90"
              initial={{ top: '18%' }}
              animate={{ top: ['18%', '82%', '18%'] }}
              transition={{ duration: 1.6, repeat: Infinity, ease: 'easeInOut' }}
            />
          </div>
          <p className="mt-2 flex items-center justify-center gap-1 text-[10px] text-stone-500">
            <QrCode className="size-3" aria-hidden />카운터 태블릿 QR · 30초마다 바뀜
          </p>
          <span className="mt-2 block rounded-lg bg-white px-2 py-1.5 text-[10px] tabular-nums ring-1 ring-stone-200">{phoneOf(scene.who, ctx)}</span>
          <Press>방문 확인</Press>
          <p className="mt-1.5 text-center text-[10px] text-stone-400">{slotText(scene, ctx)} · 시작 ±15분 안에만</p>
        </Page>
      );
    case 'done':
      return (
        <div className="grid h-full place-items-center px-5 text-center">
          <div>
            <motion.span initial={{ scale: 0.4, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: 'spring', damping: 14, stiffness: 260 }} className="inline-grid size-14 place-items-center rounded-full bg-teal-50 text-teal-700">
              <CheckCircle2 className="size-8" aria-hidden />
            </motion.span>
            <p className="mt-3 text-sm font-bold">{scene.title}</p>
            <p className="mt-1 text-[11px] text-pretty text-stone-500">{scene.body}</p>
          </div>
        </div>
      );
  }
}

const slotText = (s: SlotRef, ctx: Ctx) => `${ctx.room(s.resourceId)} ${fmtTime(s.startAt)}–${fmtEnd(s.endAt ?? s.startAt + HOUR)}`;
const same = (a: SlotRef, b: SlotRef) => a.resourceId === b.resourceId && a.startAt === b.startAt;
const phoneOf = (who: Letter, ctx: Ctx) => `010-****-${String(ctx.story.cast.findIndex((c) => c.letter === who) + 1).padStart(4, '0')}`;

function Grid({ scene, ctx, dim }: { scene: Extract<Scene, { kind: 'grid' }>; ctx: Ctx; dim?: boolean }) {
  const hours = Array.from({ length: Math.round((ctx.story.to - ctx.story.from) / HOUR) }, (_, k) => ctx.story.from + k * HOUR);
  return (
    <div className={`h-full px-3 transition-opacity ${dim ? 'opacity-40' : ''}`}>
      <p className="text-[10px] font-semibold text-stone-500">{ctx.nameOf(scene.who)}님이 보는 화면</p>
      <p className="text-sm font-bold tracking-tight">{ctx.story.storeName}</p>
      <div className="mt-2 grid gap-2">
        {ctx.story.resources.map((r) => (
          <div key={r.id} className="rounded-xl bg-white p-2 shadow-sm ring-1 ring-stone-200">
            <p className="text-[10px] font-bold">{r.name}</p>
            <div className="mt-1 grid grid-cols-4 gap-1">
              {hours.map((h) => {
                const ref = { resourceId: r.id, startAt: h };
                const isTaken = scene.taken.some((t) => same(t, ref));
                const focus = same(scene.focus, ref);
                return (
                  <span
                    key={h}
                    className={`relative rounded-md py-1 text-center text-[10px] font-semibold tabular-nums ${
                      isTaken ? 'bg-stone-100 text-stone-400 line-through decoration-stone-300' : 'bg-teal-50 text-teal-800'
                    } ${focus ? (scene.intent === 'wait' ? 'ring-2 ring-orange-400' : 'ring-2 ring-teal-600') : ''}`}
                  >
                    {fmtTime(h)}
                    {focus && !dim && (
                      <motion.span
                        aria-hidden
                        className="absolute -right-1 -bottom-1 size-4 rounded-full bg-stone-900/25 ring-2 ring-white"
                        initial={{ scale: 1.8, opacity: 0 }}
                        animate={{ scale: [1.8, 0.9, 1], opacity: [0, 1, 1] }}
                        transition={{ delay: 0.35, duration: 0.5 }}
                      />
                    )}
                  </span>
                );
              })}
            </div>
          </div>
        ))}
      </div>
      {!dim && (
        <p className="mt-2 text-center text-[10px] text-stone-500">
          {scene.intent === 'wait' ? '마감된 칸을 눌러 대기를 걸어요' : '빈 칸을 눌러 예약해요'}
        </p>
      )}
    </div>
  );
}

/** 장식용 QR 무늬(고정 패턴). 실제 체크인 QR은 /store/[id]/qr 에서 서명 토큰으로 만든다 */
function FakeQr() {
  const n = 13;
  const on = (x: number, y: number) => {
    const finder = (cx: number, cy: number) => x >= cx && x < cx + 4 && y >= cy && y < cy + 4 && !(x === cx + 1 && y > cy && y < cy + 3) && !(x === cx + 2 && y > cy && y < cy + 3);
    if (finder(0, 0) || finder(n - 4, 0) || finder(0, n - 4)) return true;
    if ((x < 5 && y < 5) || (x > n - 6 && y < 5) || (x < 5 && y > n - 6)) return false;
    return ((x * 7 + y * 13 + x * y) % 5) < 2;
  };
  return (
    <svg viewBox={`0 0 ${n} ${n}`} className="size-24 rounded bg-white p-1" aria-hidden shapeRendering="crispEdges">
      {Array.from({ length: n * n }, (_, k) => {
        const x = k % n, y = Math.floor(k / n);
        return on(x, y) ? <rect key={k} x={x} y={y} width={1} height={1} fill="#1c1917" /> : null;
      })}
    </svg>
  );
}

function WithSheet({ under, children }: { under: ReactNode; children: ReactNode }) {
  return (
    <div className="relative h-full">
      {under}
      <motion.div
        initial={{ y: '100%' }}
        animate={{ y: 0 }}
        transition={{ type: 'spring', damping: 30, stiffness: 320 }}
        className="absolute inset-x-0 bottom-0 rounded-t-3xl bg-white px-3.5 pt-2 pb-4 shadow-[0_-10px_30px_-12px_rgba(28,25,23,0.35)]"
      >
        <span className="mx-auto mb-2 block h-1 w-8 rounded-full bg-stone-300" aria-hidden />
        {children}
      </motion.div>
    </div>
  );
}

function SheetHead({ eyebrow, slot, ctx, tone }: { eyebrow: string; slot: SlotRef; ctx: Ctx; tone: 'teal' | 'stone' }) {
  return (
    <div className="flex items-center gap-2">
      <span className={`grid size-8 place-items-center rounded-xl ${tone === 'teal' ? 'bg-teal-50 text-teal-700' : 'bg-stone-100 text-stone-600'}`}>
        {tone === 'teal' ? <CalendarCheck2 className="size-4" aria-hidden /> : <Bell className="size-4" aria-hidden />}
      </span>
      <div>
        <p className="text-[10px] font-semibold text-stone-500">{eyebrow}</p>
        <p className="text-xs font-bold tabular-nums">{slotText(slot, ctx)}</p>
      </div>
    </div>
  );
}

function Fields({ who, ctx }: { who: Letter; ctx: Ctx }) {
  return (
    <div className="mt-2.5 grid grid-cols-2 gap-1.5 text-[10px]">
      <span className="rounded-lg bg-stone-50 px-2 py-1.5 ring-1 ring-stone-200">{ctx.nameOf(who)}</span>
      <span className="rounded-lg bg-stone-50 px-2 py-1.5 tabular-nums ring-1 ring-stone-200">{phoneOf(who, ctx)}</span>
      <span className="col-span-2 rounded-lg bg-stone-50 px-2 py-1.5 tabular-nums ring-1 ring-stone-200">인증번호 123456</span>
    </div>
  );
}

function Rank({ n, tone, children }: { n: 1 | 2; tone: 'teal' | 'orange'; children: ReactNode }) {
  return (
    <p className="mt-1.5 flex items-center gap-1.5 rounded-lg bg-white px-1.5 py-1 text-[10px] ring-1 ring-stone-200">
      <span className={`rounded px-1 py-px text-[9px] font-bold ${tone === 'teal' ? 'bg-teal-50 text-teal-800' : 'bg-orange-50 text-orange-800'}`}>{n}순위</span>
      <span className="truncate tabular-nums">{children}</span>
    </p>
  );
}

function Page({ title, ctx, who, children }: { title: string; ctx: Ctx; who: Letter; children: ReactNode }) {
  return (
    <div className="h-full px-3">
      <p className="text-[10px] font-semibold text-stone-500">{ctx.nameOf(who)}님 · {ctx.story.storeName}</p>
      <p className="mb-3 text-sm font-bold tracking-tight">{title}</p>
      {children}
    </div>
  );
}

/** 손가락으로 누르는 듯한 버튼: 잠깐 뒤 눌림 → 원래대로 */
function Press({ children, inline, tone = 'primary' }: { children: ReactNode; inline?: boolean; tone?: 'primary' | 'danger' }) {
  return (
    <motion.span
      animate={{ scale: [1, 1, 0.94, 1] }}
      transition={{ duration: 0.9, times: [0, 0.55, 0.75, 1], delay: 0.2 }}
      className={`${inline ? 'px-2.5 py-1.5 text-[10px]' : 'mt-3 block w-full py-2.5 text-xs'} rounded-xl text-center font-semibold text-white shadow-sm ${
        tone === 'danger' ? 'bg-red-600' : 'bg-teal-700'
      }`}
    >
      {children}
    </motion.span>
  );
}
