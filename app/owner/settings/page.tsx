import Link from 'next/link';
import { settingsAction } from '@/app/actions';
import { ActionForm, Submit } from '@/components/ActionForm';
import { Field, SectionTitle, inputCls } from '@/components/ui';
import type { Settings } from '@/lib/engine';
import { db, getStoreBySlug, getStores } from '@/lib/service';

type NumKey = { [K in keyof Settings]: Settings[K] extends number ? K : never }[keyof Settings];

const GROUPS: { title: string; toggle?: { name: 'reconfirmEnabled' | 'pullEnabled'; label: string }; fields: { key: NumKey; label: string; hint?: string }[] }[] = [
  {
    title: '노쇼 · 체크인',
    fields: [
      { key: 'noShowMinutes', label: '노쇼 판정 (분)', hint: '시작 후 이 시간까지 체크인이 없으면 노쇼' },
      { key: 'checkinWindowMinutes', label: '체크인 허용 범위 (± 분)' },
      { key: 'noShowLimit', label: '예약 제한 노쇼 횟수 (회)' },
    ],
  },
  {
    title: '사전 재확인',
    toggle: { name: 'reconfirmEnabled', label: '사전 재확인 문자 보내기' },
    fields: [
      { key: 'reconfirmDayBeforeHour', label: '전날 문자 시각 (시)' },
      { key: 'reconfirmHoursBefore', label: '당일 문자 (시작 몇 시간 전)' },
      { key: 'reconfirmDeadlineMinutes', label: '응답 마감 (시작 몇 분 전)', hint: '마감까지 응답이 없으면 자동 취소' },
    ],
  },
  {
    title: '대기 알림 · 당김',
    toggle: { name: 'pullEnabled', label: '뒷 시간 예약 당김 허용' },
    fields: [
      { key: 'offerMinutes', label: '알림 응답 시간 (분)', hint: '공실 시작이 가까우면 자동으로 줄어요' },
      { key: 'pullMinHours', label: '당김 최소 간격 (시간)', hint: '비게 될 뒷 예약이 지금부터 N시간 이상 남았을 때만' },
      { key: 'pullDiscountPct', label: '당김 할인율 (%)', hint: '0%도 가능' },
    ],
  },
  {
    title: '전화번호당 한도',
    fields: [
      { key: 'maxActiveReservations', label: '동시 예약 (건)' },
      { key: 'maxActiveWaitlists', label: '동시 대기 (건)' },
    ],
  },
];

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ store?: string }> }) {
  const { store: slug } = await searchParams;
  const d = db();
  const store = (slug && getStoreBySlug(d, slug)) || getStores(d)[0];
  const s = store.settings;

  return (
    <main className="mx-auto max-w-3xl px-4 pb-16 pt-5">
      <Link href={`/owner?store=${store.slug}`} className="text-sm text-stone-600 underline">
        ← {store.name}
      </Link>
      <h1 className="mt-2 text-xl font-bold tracking-tight">
        설정 <span className="text-sm font-semibold text-stone-500">· {store.vertical.label}</span>
      </h1>
      <ActionForm action={settingsAction} className="mt-4 grid gap-4">
        <input type="hidden" name="store" value={store.slug} />
        {GROUPS.map((g) => (
          <fieldset key={g.title} className="rounded-xl border border-stone-200 bg-white p-4">
            <legend className="sr-only">{g.title}</legend>
            <SectionTitle>{g.title}</SectionTitle>
            {g.toggle && (
              <label className="mb-3 flex min-h-9 items-center gap-2 text-sm font-semibold">
                <input type="checkbox" name={g.toggle.name} defaultChecked={s[g.toggle.name]} className="size-4 accent-teal-700" />
                {g.toggle.label}
              </label>
            )}
            <div className="grid gap-4 sm:grid-cols-3">
              {g.fields.map((f) => (
                <Field key={f.key} label={f.label} hint={f.hint}>
                  <input name={f.key} type="number" inputMode="numeric" required defaultValue={s[f.key]} className={inputCls} />
                </Field>
              ))}
            </div>
          </fieldset>
        ))}
        <Submit>저장</Submit>
      </ActionForm>
    </main>
  );
}
