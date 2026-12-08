import { ArrowLeft, Workflow } from 'lucide-react';
import Link from 'next/link';
import { OwnerFlow } from '@/components/OwnerFlow';
import { buildOwnerStory } from '@/lib/service/story';

/** 사장님 앱: 취소 1건이 대기 손님들 사이에서 연쇄로 다시 채워지는 과정을 한눈에 재생한다(데모 DB와 분리된 가상 매장). */
export default function OwnerFlowPage() {
  const story = buildOwnerStory();
  return (
    <main className="mx-auto max-w-6xl px-4 pb-16">
      <header className="pt-5">
        <Link href="/owner" className="inline-flex min-h-9 items-center gap-1 text-xs font-semibold text-stone-500 hover:text-stone-800">
          <ArrowLeft className="size-3.5" aria-hidden />
          사장님 앱
        </Link>
        <h1 className="flex items-center gap-2 text-xl font-bold tracking-tight">
          <Workflow className="size-5 text-teal-700" aria-hidden />
          빈 칸이 다시 채워지는 흐름
        </h1>
        <p className="mt-1 max-w-2xl text-sm text-pretty text-stone-600">
          손님 A~E가 15시에 몰렸을 때, 취소 1건이 2순위·1순위 대기를 따라 연쇄로 다시 채워지는 과정이에요. 실제 예약 엔진으로 돌린 결과이고, 데모 매장 데이터에는 영향을 주지 않아요.
        </p>
      </header>
      <OwnerFlow story={story} />
    </main>
  );
}
