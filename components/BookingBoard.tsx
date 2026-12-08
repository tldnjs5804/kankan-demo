'use client';
// 고객 예약 보드: 자원별 시간 칩을 한눈에 보여 주고, 칩을 누르면 바텀시트에서 예약(빈 칸) 또는 대기(마감 칸)를 받는다.
// 빈 칸을 예약하면 그 예약이 1순위이고 함께 거는 대기는 2순위 한 칸뿐이다. 마감 칸만 고르면 1순위 대기만 걸 수 있다.
import { AnimatePresence, MotionConfig, motion } from 'framer-motion';
import { Bell, CalendarCheck2, Flame, Info, Minus, Plus, Sparkles, Timer, type LucideIcon } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { bookAction, waitlistAction } from '@/app/actions';
import { fmtDate, fmtEnd, fmtTime } from '@/lib/format';
import { ActionForm, Submit } from './ActionForm';
import { Sheet } from './Sheet';
import { Field, inputCls } from './ui';

const HOUR = 3_600_000;

export type BoardCellState = 'past' | 'free' | 'held' | 'processing' | 'timedeal' | 'closed';
export type BoardCell = { startAt: number; state: BoardCellState; vacancyId: number | null };
export type BoardRow = { resource: { id: number; name: string; capacity: number | null }; cells: BoardCell[] };
export type BoardVertical = {
  resourceLabel: string;
  usageLabel: string;
  durations: number[];
  menus: { name: string; hours: number }[] | null;
  partySize: boolean;
};

type Props = {
  slug: string;
  rows: BoardRow[];
  vertical: BoardVertical;
  closeAt: number;
  offerMinutes: number;
  defaultPhone: string | null;
  /** 내 예약에서 "다른 시간으로 변경 대기"로 들어온 경우 */
  change: { id: number; label: string } | null;
};
type Sel = { ri: number; ci: number; mode: 'book' | 'wait' };

const CHIP: Record<'free' | 'held' | 'processing' | 'timedeal', { cls: string; label: string; sub: string; Icon?: LucideIcon }> = {
  free: { cls: 'bg-white text-stone-900 ring-1 ring-stone-200 shadow-xs hover:ring-teal-500 hover:bg-teal-50/60', label: '예약 가능', sub: '예약' },
  held: { cls: 'bg-stone-100 text-stone-500 hover:bg-stone-200/80', label: '마감 · 대기 가능', sub: '대기', Icon: Bell },
  processing: { cls: 'bg-sky-50 text-sky-800 ring-dashed hover:bg-sky-100', label: '대기 안내 중', sub: '안내 중', Icon: Timer },
  timedeal: { cls: 'bg-orange-50 text-orange-800 ring-1 ring-orange-200 hover:bg-orange-100', label: '타임딜', sub: '타임딜', Icon: Flame },
};

export function BookingBoard(props: Props) {
  const { rows, change, slug } = props;
  const router = useRouter();
  const [sel, setSel] = useState<Sel | null>(null);
  const close = useCallback(() => setSel(null), []);

  const visible = rows.map((r, ri) => ({
    ...r,
    ri,
    cells: r.cells.map((c, ci) => ({ ...c, ci })).filter((c) => c.state !== 'past' && c.state !== 'closed'),
  }));
  const earliest = useMemo(
    () =>
      rows
        .flatMap((r, ri) => r.cells.map((c, ci) => ({ ri, ci, c, name: r.resource.name })))
        .filter((x) => x.c.state === 'free')
        .sort((a, b) => a.c.startAt - b.c.startAt || a.ri - b.ri)
        .slice(0, 4),
    [rows],
  );
  const waitOptions = useMemo(
    () =>
      rows.flatMap((r) =>
        r.cells
          .filter((c) => c.state === 'held' || c.state === 'processing')
          .map((c) => ({ value: `${r.resource.id}:${c.startAt}`, label: `${r.resource.name} ${fmtTime(c.startAt)}` })),
      ),
    [rows],
  );

  const pick = (ri: number, ci: number) => {
    const c = rows[ri].cells[ci];
    if (c.state === 'timedeal') return router.push(`/s/${slug}/deals`);
    if (c.state === 'free' && change) return;
    setSel({ ri, ci, mode: c.state === 'free' ? 'book' : 'wait' });
  };

  const selRow = sel ? rows[sel.ri] : null;
  const selCell = sel && selRow ? selRow.cells[sel.ci] : null;
  // 시트를 연 순간의 모드를 유지한다(예약 직후 같은 칸이 마감으로 바뀌어도 성공 화면이 그대로 남도록)
  const mode = sel?.mode ?? 'book';

  if (!visible.some((r) => r.cells.length)) {
    return (
      <p className="mt-6 rounded-2xl bg-white px-4 py-10 text-center text-sm text-stone-500 ring-1 ring-stone-200">
        이 날은 예약할 수 있는 시간이 모두 지났어요. 다른 날짜를 골라 주세요.
      </p>
    );
  }

  return (
    <MotionConfig reducedMotion="user">
      <Legend />

      {!change && earliest.length > 0 && (
        <section className="mt-4" aria-labelledby="quick">
          <h2 id="quick" className="flex items-center gap-1.5 text-xs font-semibold text-stone-500">
            <Sparkles className="size-3.5 text-teal-600" aria-hidden /> 가장 빠른 빈 시간
          </h2>
          <div className="mt-2 flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none]">
            {earliest.map((x) => (
              <button
                key={`${x.ri}-${x.ci}`}
                type="button"
                onClick={() => pick(x.ri, x.ci)}
                className="flex shrink-0 items-center gap-2 rounded-full bg-teal-700 py-2 pr-4 pl-3 text-sm font-semibold text-white shadow-[0_4px_12px_-4px_rgba(15,118,110,0.5)] transition-[background-color,transform] duration-150 hover:bg-teal-800 active:scale-[0.97]"
              >
                <span className="tabular-nums">{fmtTime(x.c.startAt)}</span>
                <span className="font-normal text-teal-100">{x.name}</span>
              </button>
            ))}
          </div>
        </section>
      )}

      <div className="mt-5 grid gap-3">
        {visible.map((r, idx) => {
          const free = r.cells.filter((c) => c.state === 'free').length;
          return (
            <motion.section
              key={r.resource.id}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.28, ease: 'easeOut', delay: idx * 0.05 }}
              className="rounded-[20px] bg-white p-4 shadow-[0_1px_2px_rgba(28,25,23,0.05),0_8px_24px_-16px_rgba(28,25,23,0.18)] ring-1 ring-stone-200/70"
              aria-label={r.resource.name}
            >
              <header className="flex items-baseline justify-between gap-2">
                <h3 className="text-[15px] font-bold tracking-tight">{r.resource.name}</h3>
                <p className="text-xs text-stone-500">
                  {r.resource.capacity ? `최대 ${r.resource.capacity}명 · ` : ''}빈 시간{' '}
                  <b className={`tabular-nums ${free ? 'text-teal-700' : 'text-stone-400'}`}>{free}</b>
                </p>
              </header>
              <div className="mt-3 grid grid-cols-4 gap-2 sm:grid-cols-6">
                {r.cells.map((c) => {
                  const st = c.state as keyof typeof CHIP;
                  const conf = CHIP[st];
                  const selected = sel?.ri === r.ri && sel?.ci === c.ci;
                  const disabled = st === 'free' && !!change;
                  const Icon = conf.Icon;
                  return (
                    <button
                      key={c.startAt}
                      type="button"
                      onClick={() => pick(r.ri, c.ci)}
                      disabled={disabled}
                      aria-label={`${r.resource.name} ${fmtTime(c.startAt)} ${conf.label}`}
                      aria-pressed={selected}
                      className={`flex h-14 flex-col items-center justify-center rounded-xl text-sm transition-[background-color,box-shadow,transform,color] duration-150 ease-out active:scale-[0.95] disabled:cursor-not-allowed disabled:opacity-35 ${
                        selected ? 'bg-teal-700 text-white shadow-[0_6px_16px_-6px_rgba(15,118,110,0.7)] ring-0' : conf.cls
                      }`}
                    >
                      <span className={`font-semibold tabular-nums ${st === 'held' && !selected ? 'line-through decoration-stone-300' : ''}`}>{fmtTime(c.startAt)}</span>
                      <span className="mt-0.5 flex items-center gap-0.5 text-[10px] font-medium opacity-80">
                        {Icon && <Icon className="size-3" aria-hidden />}
                        {conf.sub}
                      </span>
                    </button>
                  );
                })}
              </div>
            </motion.section>
          );
        })}
      </div>

      <Sheet
        open={!!selCell}
        onClose={close}
        label={selRow && selCell ? `${selRow.resource.name} ${fmtTime(selCell.startAt)} ${mode === 'book' ? '예약' : '대기'}` : '예약'}
      >
        {selRow && selCell && sel &&
          (mode === 'book' ? (
            <BookPanel key={`b${sel.ri}-${sel.ci}`} {...props} row={selRow} ci={sel.ci} waitOptions={waitOptions} />
          ) : (
            <WaitPanel key={`w${sel.ri}-${sel.ci}`} {...props} row={selRow} ci={sel.ci} waitOptions={waitOptions} />
          ))}
      </Sheet>
    </MotionConfig>
  );
}

function Legend() {
  return (
    <ul className="mt-4 flex flex-wrap gap-x-3 gap-y-1.5 text-[11px] text-stone-600" aria-label="칸 상태 안내">
      {(Object.keys(CHIP) as (keyof typeof CHIP)[]).map((k) => {
        const Icon = CHIP[k].Icon;
        return (
          <li key={k} className="flex items-center gap-1.5">
            <span className={`grid size-4 place-items-center rounded-[5px] ${CHIP[k].cls}`} aria-hidden>
              {Icon && <Icon className="size-2.5" />}
            </span>
            {CHIP[k].label}
          </li>
        );
      })}
    </ul>
  );
}

type PanelProps = Props & { row: BoardRow; ci: number; waitOptions: { value: string; label: string }[] };

function SheetHeader({ Icon, eyebrow, title, sub, tone }: { Icon: LucideIcon; eyebrow: string; title: string; sub: ReactNode; tone: 'teal' | 'stone' }) {
  return (
    <div className="flex items-start gap-3 pt-1 pr-10">
      <span className={`grid size-11 shrink-0 place-items-center rounded-2xl ${tone === 'teal' ? 'bg-teal-50 text-teal-700' : 'bg-stone-100 text-stone-600'}`}>
        <Icon className="size-5" aria-hidden />
      </span>
      <div className="min-w-0">
        <p className="text-xs font-semibold text-stone-500">{eyebrow}</p>
        <h2 className="text-lg font-bold tracking-tight text-balance">{title}</h2>
        <p className="mt-0.5 text-sm font-medium text-stone-700 tabular-nums">{sub}</p>
      </div>
    </div>
  );
}

function BookPanel({ row, ci, vertical, closeAt, slug, defaultPhone, offerMinutes, waitOptions }: PanelProps) {
  const cell = row.cells[ci];
  let maxFree = 0;
  for (let i = ci; i < row.cells.length && row.cells[i].state === 'free'; i++) maxFree++;
  maxFree = Math.min(maxFree, Math.round((closeAt - cell.startAt) / HOUR));
  const [hours, setHours] = useState(1);
  const end = cell.startAt + hours * HOUR;
  const [withWait, setWithWait] = useState(false);
  const opts = waitOptions.filter((o) => o.value !== `${row.resource.id}:${cell.startAt}`);

  return (
    <>
      <SheetHeader
        Icon={CalendarCheck2}
        tone="teal"
        eyebrow="빈 시간 예약"
        title={row.resource.name}
        sub={
          <>
            {fmtDate(cell.startAt)} {fmtTime(cell.startAt)}–{fmtEnd(end)}
          </>
        }
      />
      <ActionForm action={bookAction} className="mt-5 grid gap-5" hideOnSuccess successHref={`/s/${slug}/me`} successLabel="내 예약 보기">
        <input type="hidden" name="store" value={slug} />
        <input type="hidden" name="resourceId" value={row.resource.id} />
        <input type="hidden" name="startAt" value={cell.startAt} />
        <UsagePicker vertical={vertical} maxHours={maxFree} capacity={row.resource.capacity} onHours={setHours} />
        <IdentityBlock defaultPhone={defaultPhone} />

        <div className={`rounded-2xl ring-1 transition-[background-color,box-shadow] duration-200 ${withWait ? 'bg-stone-50 ring-stone-300' : 'ring-stone-200'}`}>
          <button
            type="button"
            role="switch"
            aria-checked={withWait}
            disabled={opts.length === 0}
            onClick={() => setWithWait((v) => !v)}
            className="flex w-full items-center gap-3 px-4 py-3.5 text-left disabled:opacity-50"
          >
            <Bell className="size-5 shrink-0 text-stone-500" aria-hidden />
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-semibold">더 원하는 시간에 대기 걸기 <span className="font-normal text-stone-500">(선택)</span></span>
              <span className="block text-xs text-pretty text-stone-500">
                {opts.length ? '지금 예약이 1순위, 더 원하는 마감 칸을 2순위로 걸어 둬요.' : '이 날은 마감된 칸이 없어 대기를 걸 수 없어요.'}
              </span>
            </span>
            <span className={`relative h-6 w-10 shrink-0 rounded-full transition-colors duration-200 ${withWait ? 'bg-teal-600' : 'bg-stone-300'}`} aria-hidden>
              <span className={`absolute top-0.5 left-0.5 size-5 rounded-full bg-white shadow transition-transform duration-200 ${withWait ? 'translate-x-4' : ''}`} />
            </span>
          </button>
          <AnimatePresence initial={false}>
            {withWait && (
              <motion.div
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: 'auto', opacity: 1 }}
                exit={{ height: 0, opacity: 0, transition: { duration: 0.15 } }}
                className="overflow-hidden"
              >
                <div className="grid gap-3 px-4 pb-4">
                  <input type="hidden" name="withWait" value="on" />
                  <RankLadder
                    rank1={`${row.resource.name} ${fmtTime(cell.startAt)}–${fmtEnd(end)} · 지금 예약`}
                    rank2={
                      <select name="rank2" required aria-label="2순위로 기다릴 시간" className={`${inputCls} w-full`} defaultValue="">
                        <option value="" disabled>마감 칸 선택</option>
                        {opts.map((o) => (
                          <option key={o.value} value={o.value}>{o.label}</option>
                        ))}
                      </select>
                    }
                  />
                  <WaitNotes offerMinutes={offerMinutes} />
                  <Consent />
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        <div className="sticky bottom-0 -mx-5 bg-gradient-to-t from-white from-70% to-white/0 px-5 pt-4">
          <Submit className="w-full">{withWait ? '예약하고 대기 걸기' : '예약 확정'}</Submit>
        </div>
      </ActionForm>
    </>
  );
}

function WaitPanel({ row, ci, vertical, closeAt, slug, defaultPhone, offerMinutes, waitOptions, change }: PanelProps) {
  const cell = row.cells[ci];
  const [hours, setHours] = useState(1);
  const end = cell.startAt + hours * HOUR;
  const maxHours = Math.round((closeAt - cell.startAt) / HOUR);
  const opts = waitOptions.filter((o) => o.value !== `${row.resource.id}:${cell.startAt}`);

  return (
    <>
      <SheetHeader
        Icon={Bell}
        tone="stone"
        eyebrow={change ? '변경 대기 · 2순위' : '1순위 대기'}
        title={row.resource.name}
        sub={
          <>
            {fmtDate(cell.startAt)} {fmtTime(cell.startAt)}–{fmtEnd(end)}
          </>
        }
      />
      <p className="mt-4 flex gap-2 rounded-2xl bg-stone-50 p-3.5 text-sm text-pretty text-stone-700">
        <Info className="mt-0.5 size-4 shrink-0 text-stone-400" aria-hidden />
        <span>
          지금은 예약이 차 있어요. 취소나 노쇼로 자리가 나면 문자로 알려드리고, <b>{offerMinutes}분 안에 &lsquo;변경 확정&rsquo;</b>을 누르면 예약돼요.
        </span>
      </p>
      <ActionForm action={waitlistAction} className="mt-5 grid gap-5" hideOnSuccess successHref={`/s/${slug}/me`} successLabel="내 대기 보기">
        <input type="hidden" name="store" value={slug} />
        <input type="hidden" name="rank1Resource" value={row.resource.id} />
        <input type="hidden" name="rank1Start" value={cell.startAt} />
        {change && <input type="hidden" name="sourceReservationId" value={change.id} />}
        <UsagePicker vertical={vertical} maxHours={maxHours} capacity={row.resource.capacity} onHours={setHours} />
        {change ? (
          <div className="grid gap-3">
            <RankLadder rank1={`${change.label} · 지금 예약`} rank2={<span className="font-semibold">{row.resource.name} {fmtTime(cell.startAt)}–{fmtEnd(end)}</span>} />
            <WaitNotes offerMinutes={offerMinutes} />
          </div>
        ) : (
          <p className="text-xs text-pretty text-stone-500">
            마감 칸만 기다릴 때는 1순위 한 칸만 걸 수 있어요. 2순위까지 쓰려면 빈 시간을 먼저 예약하면서 &lsquo;더 원하는 시간에 대기 걸기&rsquo;를 켜 주세요.
          </p>
        )}
        <IdentityBlock defaultPhone={defaultPhone} />
        <Consent />
        <div className="sticky bottom-0 -mx-5 bg-gradient-to-t from-white from-70% to-white/0 px-5 pt-4">
          <Submit className="w-full">{change ? '변경 대기 등록' : '1순위 대기 등록'}</Submit>
        </div>
      </ActionForm>
    </>
  );
}

/** 순위 사다리: 1순위 = 지금 예약(고정), 2순위 = 기다릴 마감 칸 하나. */
function RankLadder({ rank1, rank2 }: { rank1: string; rank2: ReactNode }) {
  return (
    <ol className="grid gap-2 text-sm">
      <li className="flex items-center gap-2.5 rounded-xl bg-white px-3 py-2.5 ring-1 ring-stone-200">
        <span className="shrink-0 rounded-md bg-teal-50 px-1.5 py-0.5 text-[11px] font-bold text-teal-800">1순위</span>
        <span className="min-w-0 text-pretty text-stone-700 tabular-nums">{rank1}</span>
      </li>
      <li className="flex items-center gap-2.5 rounded-xl bg-white px-3 py-2 ring-1 ring-stone-200">
        <span className="shrink-0 rounded-md bg-orange-50 px-1.5 py-0.5 text-[11px] font-bold text-orange-800">2순위</span>
        <span className="min-w-0 flex-1 tabular-nums">{rank2}</span>
      </li>
    </ol>
  );
}

function WaitNotes({ offerMinutes }: { offerMinutes: number }) {
  return (
    <ul className="grid gap-1 text-xs text-pretty text-stone-600">
      <li className="flex gap-1.5"><span aria-hidden>·</span>2순위 자리가 나면 문자를 드려요. {offerMinutes}분 안에 확정하면 옮겨져요.</li>
      <li className="flex gap-1.5 font-semibold text-stone-800"><span aria-hidden>·</span>2순위로 옮겨지면 1순위였던 지금 예약은 풀려서 다른 손님에게 열려요.</li>
    </ul>
  );
}

function Consent() {
  return (
    <label className="flex min-h-11 cursor-pointer items-start gap-2.5 text-sm text-pretty">
      <input type="checkbox" name="consent" required className="mt-0.5 size-[18px] shrink-0 accent-teal-700" />
      <span>자리가 나면 문자로 안내받는 데 동의해요.</span>
    </label>
  );
}

function IdentityBlock({ defaultPhone }: { defaultPhone: string | null }) {
  return (
    <fieldset className="grid gap-3">
      <legend className="mb-2 text-xs font-semibold text-stone-500">예약자 정보</legend>
      <div className="grid grid-cols-2 gap-2">
        <Field label="이름">
          <input name="name" required maxLength={20} autoComplete="name" className={inputCls} placeholder="홍길동" />
        </Field>
        <Field label="휴대폰 번호">
          <input name="phone" required inputMode="tel" autoComplete="tel" defaultValue={defaultPhone ?? ''} className={inputCls} placeholder="010-0000-0000" />
        </Field>
      </div>
      <Field label="인증번호" hint="데모에서는 항상 123456이에요.">
        <input name="code" required inputMode="numeric" maxLength={6} autoComplete="one-time-code" className={inputCls} placeholder="6자리" />
      </Field>
    </fieldset>
  );
}

/** 업종별 이용 선택: 미용실=시술, 그 외=이용 시간. 식당은 인원도 고른다. */
function UsagePicker({ vertical, maxHours, capacity, onHours }: { vertical: BoardVertical; maxHours: number; capacity: number | null; onHours: (h: number) => void }) {
  const [party, setParty] = useState(2);
  const maxParty = capacity ?? 12;
  const choices = vertical.menus
    ? vertical.menus.filter((m) => m.hours <= maxHours).map((m) => ({ name: 'menu', value: m.name, label: m.name, sub: `${m.hours}시간`, hours: m.hours }))
    : vertical.durations.filter((h) => h <= maxHours).map((h) => ({ name: 'hours', value: String(h), label: `${h}시간`, sub: '', hours: h }));

  return (
    <div className="grid gap-4">
      <fieldset>
        <legend className="mb-2 text-xs font-semibold text-stone-500">{vertical.menus ? '시술' : `${vertical.usageLabel} 시간`}</legend>
        <div className="flex flex-wrap gap-2">
          {choices.map((c, i) => (
            <label
              key={c.value}
              className="flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl px-4 text-sm font-semibold ring-1 ring-stone-200 transition-[background-color,color,box-shadow] duration-150 has-checked:bg-stone-900 has-checked:text-white has-checked:ring-stone-900 has-focus-visible:outline-2 has-focus-visible:outline-teal-600"
            >
              <input type="radio" name={c.name} value={c.value} defaultChecked={i === 0} onChange={() => onHours(c.hours)} className="sr-only" />
              {c.label}
              {c.sub && <span className="text-xs font-normal opacity-70">{c.sub}</span>}
            </label>
          ))}
        </div>
      </fieldset>
      {vertical.partySize && (
        <fieldset>
          <legend className="mb-2 text-xs font-semibold text-stone-500">인원 {capacity ? <span className="font-normal">(이 {vertical.resourceLabel} 최대 {capacity}명)</span> : null}</legend>
          <div className="inline-flex items-center rounded-xl ring-1 ring-stone-200">
            <button type="button" onClick={() => setParty((p) => Math.max(1, p - 1))} disabled={party <= 1} className="grid size-11 place-items-center text-stone-600 disabled:opacity-30" aria-label="인원 줄이기">
              <Minus className="size-4" />
            </button>
            <output className="w-12 text-center text-base font-bold tabular-nums" aria-live="polite">{party}명</output>
            <button type="button" onClick={() => setParty((p) => Math.min(maxParty, p + 1))} disabled={party >= maxParty} className="grid size-11 place-items-center text-stone-600 disabled:opacity-30" aria-label="인원 늘리기">
              <Plus className="size-4" />
            </button>
          </div>
          <input type="hidden" name="partySize" value={party} />
        </fieldset>
      )}
    </div>
  );
}
