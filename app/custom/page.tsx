import { ArrowLeft, Puzzle } from 'lucide-react';
import Link from 'next/link';
import { GolfCustomDemo } from '@/components/custom/GolfCustomDemo';
import { buildGolfStory } from '@/lib/custom/golf';

/** Custom 플랜 시연: 사장님 요청으로 추가한 맞춤 기능(스크린골프 타석·장비 배정)의 적용 전/후 비교. 데모 DB와 분리. */
export default function CustomPlanPage() {
  const story = buildGolfStory();
  return (
    <main className="mx-auto max-w-6xl px-4 pb-16">
      <header className="pt-5">
        <Link href="/" className="inline-flex min-h-9 items-center gap-1 text-xs font-semibold text-stone-500 hover:text-stone-800">
          <ArrowLeft className="size-3.5" aria-hidden />
          처음
        </Link>
        <h1 className="flex items-center gap-2 text-xl font-bold tracking-tight">
          <Puzzle className="size-5 text-teal-700" aria-hidden />
          Custom 플랜 시연 · 스크린골프 타석·장비 배정
        </h1>
        <p className="mt-1 max-w-3xl text-sm text-pretty text-stone-600">
          Custom 플랜은 사장님이 원하는 기능을 요청하면 칸칸이 그 매장만을 위한 기능을 공통 예약 엔진 위에 더해 주는 플랜이에요. 같은 날 저녁 예약 요청 5건을 기능 적용 전과 후에 똑같이 넣어
          비교해요. 가상 매장이라 데모 매장 데이터에는 영향을 주지 않아요.
        </p>
      </header>
      <GolfCustomDemo story={story} />
    </main>
  );
}
