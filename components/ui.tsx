// 공용 표시 요소: 상태 배지, 입력 필드, 섹션 제목. 상태색은 모든 화면에서 같은 뜻으로 쓴다.
import type { ReactNode } from 'react';

export const TONE = {
  booked: 'bg-stone-200 text-stone-800',
  pending: 'bg-amber-100 text-amber-900',
  checked: 'bg-emerald-100 text-emerald-900',
  noshow: 'bg-rose-100 text-rose-900',
  vacancy: 'bg-sky-50 text-sky-900 ring-1 ring-dashed ring-sky-400',
  deal: 'bg-orange-100 text-orange-900',
  muted: 'bg-stone-100 text-stone-500',
  accent: 'bg-teal-50 text-teal-900',
} as const;
export type Tone = keyof typeof TONE;

export function Badge({ tone, children }: { tone: Tone; children: ReactNode }) {
  return <span className={`inline-flex items-center rounded px-1.5 py-0.5 text-[11px] font-semibold whitespace-nowrap ${TONE[tone]}`}>{children}</span>;
}

export const statusTone = (status: string, label?: string): Tone => {
  if (label === '재확인 대기') return 'pending';
  return ({ CONFIRMED: 'booked', CHECKED_IN: 'checked', NO_SHOW: 'noshow', NOSHOW_REVOKED: 'muted', CANCELLED: 'muted', MOVED: 'muted' } as Record<string, Tone>)[status] ?? 'muted';
};

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-semibold text-stone-600">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-stone-500">{hint}</span>}
    </label>
  );
}

export const inputCls =
  'block w-full min-h-12 rounded-xl border border-stone-200 bg-stone-50/60 px-3.5 text-[15px] text-stone-900 transition-[border-color,background-color] duration-150 placeholder:text-stone-400 focus:border-teal-600 focus:bg-white';

export function SectionTitle({ children, aside }: { children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="mb-2 flex items-baseline justify-between gap-2">
      <h2 className="text-sm font-bold tracking-tight text-stone-900">{children}</h2>
      {aside && <div className="text-xs text-stone-500">{aside}</div>}
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="rounded-lg border border-dashed border-stone-300 px-3 py-4 text-center text-sm text-stone-500">{children}</p>;
}

export const btn = (variant: 'primary' | 'secondary' | 'ghost' | 'danger' = 'primary') =>
  ({
    primary: `${PRESS} min-h-12 rounded-xl bg-teal-700 px-5 text-[15px] font-semibold text-white shadow-[0_1px_2px_rgba(15,118,110,0.3),0_4px_12px_-4px_rgba(15,118,110,0.45)] hover:bg-teal-800`,
    secondary: `${PRESS} min-h-11 rounded-xl border border-stone-200 bg-white px-4 text-sm font-semibold text-stone-800 shadow-xs hover:bg-stone-50`,
    ghost: `${PRESS} min-h-9 rounded-lg px-2.5 text-xs font-semibold text-stone-700 hover:bg-stone-200/70`,
    danger: `${PRESS} min-h-11 rounded-xl border border-rose-200 bg-white px-4 text-sm font-semibold text-rose-700 hover:bg-rose-50`,
  })[variant];

/** 버튼 공통: 눌림 피드백은 transform만, 전환 속성은 명시 */
const PRESS =
  'inline-flex items-center justify-center transition-[background-color,box-shadow,transform] duration-150 ease-out active:scale-[0.97] disabled:pointer-events-none disabled:opacity-60';
