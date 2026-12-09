import Link from 'next/link';
import { btn } from '@/components/ui';
import { db, getStores } from '@/lib/service';

export default function Home() {
  const stores = getStores(db());
  return (
    <main className="mx-auto max-w-3xl px-4 py-8">
      <h1 className="text-2xl font-bold tracking-tight">칸칸</h1>
      <p className="mt-1 text-sm text-stone-600">취소·노쇼로 생긴 빈 칸을 대기자, 당김, 타임딜 순서로 다시 채웁니다.</p>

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
        <Link href="/owner/flow" className={btn('primary')}>사장님 시점: 빈 칸이 다시 채워지는 흐름 보기</Link>
        <Link href="/custom" className={btn('secondary')}>Custom 플랜 시연: 스크린골프 타석·장비 배정</Link>
        <Link href="/demo" className={btn('secondary')}>데모 도구 (시계 · 문자함 · 초기화)</Link>
      </div>
    </main>
  );
}
