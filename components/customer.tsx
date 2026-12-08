// 고객 사이트 공용 조각: 매장 헤더·탭, 인증 입력, 업종별 이용 입력(시간/시술/인원)
import { CalendarDays, Clock3, Flame, Mic2, Scissors, UserRound, UtensilsCrossed } from 'lucide-react';
import Link from 'next/link';
import type { Store } from '@/lib/service';
import { Field, inputCls } from './ui';

const VERTICAL_ICON = { practice: Mic2, salon: Scissors, restaurant: UtensilsCrossed } as const;

export function StoreHeader({ store, active }: { store: Store; active: 'book' | 'deals' | 'me' }) {
  const Icon = VERTICAL_ICON[store.vertical.key as keyof typeof VERTICAL_ICON] ?? Mic2;
  const tab = (key: typeof active, href: string, label: string, TabIcon: typeof Mic2) => (
    <Link
      href={href}
      aria-current={active === key ? 'page' : undefined}
      className={`relative flex min-h-11 flex-1 items-center justify-center gap-1.5 text-sm font-semibold transition-colors duration-150 ${
        active === key ? 'text-stone-900' : 'text-stone-400 hover:text-stone-700'
      }`}
    >
      <TabIcon className="size-4" aria-hidden />
      {label}
      {active === key && <span className="absolute inset-x-6 bottom-0 h-0.5 rounded-full bg-teal-600" aria-hidden />}
    </Link>
  );
  return (
    <>
      <header className="bg-white">
        <div className="mx-auto flex max-w-lg items-center gap-3 px-4 pt-5 pb-3">
          <span className="grid size-11 place-items-center rounded-2xl bg-gradient-to-br from-teal-600 to-teal-800 text-white shadow-[0_6px_16px_-8px_rgba(15,118,110,0.8)]">
            <Icon className="size-5" aria-hidden />
          </span>
          <div className="min-w-0">
            <h1 className="truncate text-lg font-bold tracking-tight">{store.name}</h1>
            <p className="flex items-center gap-1 text-xs text-stone-500">
              <Clock3 className="size-3" aria-hidden />
              {store.vertical.label} · 영업 {store.openHour}:00–{store.closeHour}:00
            </p>
          </div>
        </div>
      </header>
      <nav className="sticky top-0 z-20 sm:top-10 border-b border-stone-200/80 bg-white/85 backdrop-blur-md" aria-label="고객 메뉴">
        <div className="mx-auto flex max-w-lg px-2">
          {tab('book', `/s/${store.slug}`, '예약', CalendarDays)}
          {tab('deals', `/s/${store.slug}/deals`, '타임딜', Flame)}
          {tab('me', `/s/${store.slug}/me`, '내 예약', UserRound)}
        </div>
      </nav>
    </>
  );
}

export function IdentityFields({ defaultPhone }: { defaultPhone?: string | null }) {
  return (
    <div className="grid gap-3">
      <Field label="이름">
        <input name="name" required maxLength={20} autoComplete="name" className={inputCls} placeholder="홍길동" />
      </Field>
      <Field label="휴대폰 번호">
        <input name="phone" required inputMode="tel" autoComplete="tel" defaultValue={defaultPhone ?? ''} className={inputCls} placeholder="010-0000-0000" />
      </Field>
      <Field label="인증번호" hint="데모에서는 인증번호가 항상 123456이에요.">
        <input name="code" required inputMode="numeric" maxLength={6} autoComplete="one-time-code" className={inputCls} placeholder="6자리" />
      </Field>
    </div>
  );
}

/** 업종별 이용 입력: 미용실=시술 메뉴, 식당=시간+인원, 연습실=시간 */
export function UsageFields({ store, maxHours }: { store: Store; maxHours?: number }) {
  const v = store.vertical;
  const durations = v.durations.filter((h) => !maxHours || h <= maxHours);
  return (
    <div className="grid grid-cols-2 gap-3">
      {v.menus ? (
        <Field label="시술">
          <select name="menu" required className={inputCls} defaultValue={v.menus[0].name}>
            {v.menus.filter((m) => !maxHours || m.hours <= maxHours).map((m) => (
              <option key={m.name} value={m.name}>{m.name} ({m.hours}시간)</option>
            ))}
          </select>
        </Field>
      ) : (
        <Field label={`${v.usageLabel} 시간`}>
          <select name="hours" required className={inputCls} defaultValue={durations[0]}>
            {durations.map((h) => (
              <option key={h} value={h}>{h}시간</option>
            ))}
          </select>
        </Field>
      )}
      {v.partySize && (
        <Field label="인원">
          <input name="partySize" type="number" min={1} max={12} required defaultValue={2} className={inputCls} />
        </Field>
      )}
    </div>
  );
}
