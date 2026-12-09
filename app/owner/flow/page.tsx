import { ArrowLeft, Workflow } from 'lucide-react';
import Link from 'next/link';
import { OwnerFlow } from '@/components/OwnerFlow';
import { DEFAULT_SETTINGS, kstDayStart } from '@/lib/engine';
import { buildInsights } from '@/lib/engine/insights';
import { db, getStoreBySlug, sync } from '@/lib/service';
import { generateHistory } from '@/lib/service/history';
import { buildOwnerStory } from '@/lib/service/story';
import { VERTICALS } from '@/lib/verticals';

const SLUG = 'practice';

/**
 * 사장님 앱 "칸칸 한눈에 보기": 연습실의 하루(예약 → 연쇄 회수 → 노쇼 예방 → 당김·타임딜 → QR·노쇼)를 실제 엔진으로 돌려 재생하고,
 * 하루 정산·요금제, 데이터 기반 운영 최적화(가상 24주 이력), 업종 모듈까지 한 화면에서 넘겨 본다.
 * 하루 재생은 데모 DB와 분리된 메모리 DB에서 돌고, 최적화 추천의 "적용" 버튼만 데모 매장(연습실) 설정을 바꾼다.
 */
export default async function OwnerFlowPage({ searchParams }: { searchParams: Promise<{ ch?: string }> }) {
  const { ch } = await searchParams;
  const d = db();
  const now = sync(d);
  const store = getStoreBySlug(d, SLUG)!;
  const v = VERTICALS.practice;
  const story = buildOwnerStory();
  const history = generateHistory({ seed: 7, weeks: 24, resources: 3, openHour: v.openHour, closeHour: v.closeHour, end: kstDayStart(now) });
  const insights = buildInsights(history, store.settings, v.hourlyPrice, v.openHour, v.closeHour);
  const base = { ...DEFAULT_SETTINGS, ...v.settings };
  const defaults = {
    reconfirmDayBeforeHour: base.reconfirmDayBeforeHour,
    reconfirmHoursBefore: base.reconfirmHoursBefore,
    offerMinutes: base.offerMinutes,
    pullDiscountPct: base.pullDiscountPct,
  };
  return (
    <main className="mx-auto max-w-6xl px-4 pb-16">
      <header className="pt-5">
        <Link href="/owner" className="inline-flex min-h-9 items-center gap-1 text-xs font-semibold text-stone-500 hover:text-stone-800">
          <ArrowLeft className="size-3.5" aria-hidden />
          사장님 앱
        </Link>
        <h1 className="flex items-center gap-2 text-xl font-bold tracking-tight">
          <Workflow className="size-5 text-teal-700" aria-hidden />
          칸칸 한눈에 보기
        </h1>
        <p className="mt-1 max-w-3xl text-sm text-pretty text-stone-600">
          연습실의 하루를 따라가며 문자 링크 예약, 빈자리 연쇄 회수, 재확인으로 노쇼 예방, 당김 할인·타임딜, QR 방문 확인과 노쇼 재판매를 보고, 이어서 하루 정산·요금제,
          매장 데이터 기반 운영 최적화, 업종 모듈까지 넘겨 봐요. 하루 재생은 실제 예약 엔진으로 돌린 결과이고 데모 매장 데이터에는 영향을 주지 않아요.
        </p>
      </header>
      <OwnerFlow story={story} insights={insights} storeSlug={SLUG} defaults={defaults} initialChapter={ch} />
    </main>
  );
}
