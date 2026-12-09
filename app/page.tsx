import Link from 'next/link';
import { btn } from '@/components/ui';
import { db, getStores } from '@/lib/service';

export default function Home() {
  const stores = getStores(db());
  return (
    <main className="mx-auto max-w-3xl px-4 py-8">
      <h1 className="text-2xl font-bold tracking-tight">칸칸</h1>
      <p className="mt-1 text-sm text-pretty text-stone-600">소상공인 예약 운영 · 노쇼 손실 회수 SaaS. 손님은 앱 없이 문자 링크로 예약하고, 취소·노쇼로 생긴 빈 칸은 대기 손님 → 당김 할인 → 타임딜 순서로 다시 채워요.</p>

      <ul className="mt-6 divide-y divide-stone-200 rounded-xl border border-stone-200 bg-white">
        {stores.map((s) => (
          <li key={s.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
            <span className="w-14 text-xs font-semibold text-stone-500">{s.vertical.label}</span>
            <span className="min-w-0 flex-1 font-semibold">{s.name}</span>
            <Link href={`/s/${s.slug}`} className={btn('secondary')}>고객 예약</Link>
            <Link href={`/owner?store=${s.slug}`} className={btn('secondary')}>사장님 앱</Link>
            <Link href={`/store/${s.id}/qr`} className={btn('ghost')}>체크인 QR</Link>
          </li>
        ))}
      </ul>

      <div className="mt-6 flex flex-wrap gap-2">
        <Link href="/owner/flow" className={btn('primary')}>칸칸 한눈에 보기 (하루 흐름 · 정산 · 데이터 최적화 · 업종 모듈)</Link>
        <Link href="/demo" className={btn('secondary')}>데모 도구 (시계 · 문자함 · 초기화)</Link>
      </div>
    </main>
  );
}
