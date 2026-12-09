'use client';
// 업종 모듈 패널: 공통 예약 엔진은 하나이고, 업종마다 "예약 대상 자원"과 "소요 시간 규칙"만 갈아 끼운다는 구조를 보여 준다.
import { ArrowUpRight, Boxes, Cpu, Wrench } from 'lucide-react';
import Link from 'next/link';
import { CORE_ENGINE, MODULES } from '@/lib/modules';
import type { VerticalKey } from '@/lib/verticals';

/** 데모 DB의 업종별 매장 slug */
const DEMO_SLUG: Record<VerticalKey, string> = { practice: 'practice', salon: 'salon', restaurant: 'bistro' };

export function ModulesPanel() {
  return (
    <div className="grid gap-4">
      <section className="rounded-[20px] bg-stone-900 p-4 text-stone-100" aria-label="공통 예약 엔진">
        <p className="flex items-center gap-1.5 text-xs font-semibold text-teal-300">
          <Cpu className="size-3.5" aria-hidden />
          공통 예약 엔진 · 모든 업종이 같은 규칙으로 돌아가요
        </p>
        <ul className="mt-2.5 flex flex-wrap gap-1.5">
          {CORE_ENGINE.map((c) => (
            <li key={c} className="rounded-lg bg-white/10 px-2.5 py-1 text-xs font-semibold">{c}</li>
          ))}
        </ul>
      </section>
      <p className="flex items-center gap-1.5 text-xs font-semibold text-stone-500">
        <Boxes className="size-3.5" aria-hidden />
        그 위에 업종별 자원 관리 모듈을 얹어요
      </p>
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {MODULES.map((m) => (
          <li key={m.key} className={`flex flex-col rounded-[20px] bg-white p-4 ${m.vertical ? 'ring-1 ring-stone-200/70' : 'border-2 border-dashed border-stone-300'} shadow-[0_1px_2px_rgba(28,25,23,0.05)]`}>
            <div className="flex items-start justify-between gap-2">
              <h3 className="text-sm font-bold">{m.label}</h3>
              <span className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold ${m.vertical ? 'bg-teal-50 text-teal-800' : 'bg-stone-100 text-stone-600'}`}>
                {m.vertical ? '데모 동작' : '설계안'}
              </span>
            </div>
            <dl className="mt-2 grid gap-2 text-xs">
              <div>
                <dt className="font-semibold text-stone-500">예약 대상</dt>
                <dd>{m.resources.join(' · ')}</dd>
              </div>
              <div>
                <dt className="font-semibold text-stone-500">이용 시간</dt>
                <dd className="text-pretty">{m.duration}</dd>
              </div>
              <div>
                <dt className="font-semibold text-stone-500">업종 규칙</dt>
                <dd>
                  <ul className="list-disc pl-4 text-pretty text-stone-700">
                    {m.rules.map((r) => <li key={r}>{r}</li>)}
                  </ul>
                </dd>
              </div>
            </dl>
            <p className="mt-auto pt-3 text-[11px] text-stone-500">추천 구성 · <b className="text-stone-700">{m.plan}</b></p>
            {m.vertical && (
              <div className="mt-2 flex gap-3 text-xs font-semibold">
                <Link href={`/owner?store=${DEMO_SLUG[m.vertical]}`} className="inline-flex min-h-9 items-center gap-0.5 text-teal-800 underline">
                  사장님 화면<ArrowUpRight className="size-3" aria-hidden />
                </Link>
                <Link href={`/s/${DEMO_SLUG[m.vertical]}`} className="inline-flex min-h-9 items-center gap-0.5 text-teal-800 underline">
                  손님 화면<ArrowUpRight className="size-3" aria-hidden />
                </Link>
              </div>
            )}
          </li>
        ))}
      </ul>
      <p className="flex items-start gap-1.5 rounded-xl bg-stone-50 px-3 py-2.5 text-xs text-pretty text-stone-600">
        <Wrench className="mt-px size-3.5 shrink-0" aria-hidden />
        스크린골프·에스테틱처럼 자원이 여러 겹(룸 + 타석, 관리사 + 관리실)인 업종은 Custom 플랜에서 자원 조합 규칙만 추가해요. 대기·연쇄 이동·당김·타임딜·재확인은 엔진 그대로예요.
      </p>
    </div>
  );
}
