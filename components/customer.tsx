// 고객 사이트 공용 조각: 매장 헤더·탭, 인증 입력, 업종별 이용 입력(시간/시술/인원)
import Link from 'next/link';
import type { Store } from '@/lib/service';
import { Field, inputCls } from './ui';

export function StoreHeader({ store, active }: { store: Store; active: 'book' | 'deals' | 'me' }) {
  const tab = (key: typeof active, href: string, label: string) => (
    <Link
      href={href}
      aria-current={active === key ? 'page' : undefined}
      className={`flex min-h-10 flex-1 items-center justify-center border-b-2 text-sm font-semibold ${
        active === key ? 'border-teal-700 text-teal-800' : 'border-transparent text-stone-500 hover:text-stone-800'
      }`}
    >
      {label}
    </Link>
  );
  return (
    <header className="bg-white">
      <div className="mx-auto max-w-lg px-4 pt-4">
        <p className="text-xs font-semibold text-stone-500">{store.vertical.label}</p>
        <h1 className="text-lg font-bold tracking-tight">{store.name}</h1>
      </div>
      <nav className="mx-auto mt-2 flex max-w-lg border-b border-stone-200 px-2">
        {tab('book', `/s/${store.slug}`, '예약')}
        {tab('deals', `/s/${store.slug}/deals`, '타임딜')}
        {tab('me', `/s/${store.slug}/me`, '내 예약')}
      </nav>
    </header>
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
