'use client';
// 하루 정산 · 요금제 패널: 시연 하루 동안 비었던 칸이 어떻게 다시 찼는지(정산표)와,
// 되찾은 매출로 칸칸 월 구독료(Basic·Standard·Premium)를 몇 건이면 메우는지(손익분기)를 함께 보여 준다.
import { CalendarCheck2, CircleDollarSign, Hand, MessageSquareText, UserX } from 'lucide-react';
import { fmtEnd, fmtTime } from '@/lib/format';
import { ADDONS, MARKET_REF, PLANS, PROPOSAL_PER_RECOVERY, breakEven, savingsVsMarket } from '@/lib/plans';
import type { OwnerStory } from '@/lib/service/story';

const won = (n: number) => `${n.toLocaleString('ko-KR')}원`;
const signedWon = (n: number) => (n < 0 ? `−${won(-n)}` : won(n));

export function SettlePanel({ story }: { story: OwnerStory }) {
  const sm = story.summary;
  const room = (id: number) => story.resources.find((r) => r.id === id)?.name ?? '';
  const nameOf = (l: string | null) => (l ? `${l} ${story.cast.find((c) => c.letter === l)?.name ?? ''}` : '—');
  const net = sm.recovered.net;
  const basic = PLANS[0].monthly!;
  const noShows = story.steps.at(-1)?.kpi.noShows ?? 0;
  return (
    <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
      <section className={`${card} p-4`} aria-label="오늘 하루 정산">
        <h3 className="text-sm font-bold">오늘 하루 정산 <span className="font-normal text-stone-500">· {fmtTime(sm.endAt)} 마감 기준</span></h3>
        <ul className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Tile Icon={CalendarCheck2} label="다시 채운 칸" value={`${sm.filled} / ${sm.vacancies}칸`} />
          <Tile Icon={CircleDollarSign} label="되찾은 매출" value={won(net)} accent />
          <Tile Icon={MessageSquareText} label="자동 문자" value={`${sm.sms}건`} />
          <Tile Icon={Hand} label="사장님 조작" value={`${sm.ownerActions}회`} />
        </ul>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[30rem] text-left text-xs">
            <caption className="sr-only">비었던 칸별 회수 내역</caption>
            <thead className="text-stone-500">
              <tr className="border-b border-stone-200">
                <th scope="col" className="py-1.5 pr-2 font-semibold">비었던 칸</th>
                <th scope="col" className="py-1.5 pr-2 font-semibold">이유</th>
                <th scope="col" className="py-1.5 pr-2 font-semibold">채운 방법</th>
                <th scope="col" className="py-1.5 pr-2 font-semibold">채운 손님</th>
                <th scope="col" className="py-1.5 text-right font-semibold">되찾은 매출</th>
              </tr>
            </thead>
            <tbody>
              {sm.rows.map((r) => (
                <tr key={`${r.resourceId}-${r.startAt}`} className="border-b border-stone-100 align-top">
                  <td className="py-2 pr-2 font-semibold whitespace-nowrap tabular-nums">{room(r.resourceId)} {fmtTime(r.startAt)}~{fmtEnd(r.endAt)}</td>
                  <td className="py-2 pr-2 text-stone-600">{r.reason}{r.lostBy && <span className="block text-[11px] text-stone-400">{nameOf(r.lostBy)}</span>}</td>
                  <td className="py-2 pr-2">{r.via}</td>
                  <td className="py-2 pr-2 text-stone-600">{nameOf(r.filledBy)}</td>
                  <td className={`py-2 text-right font-semibold tabular-nums ${r.amount < 0 ? 'text-stone-500' : r.amount === 0 ? 'text-stone-400' : 'text-stone-900'}`}>
                    {signedWon(r.amount)}
                    {r.amount === 0 && r.filledBy && <span className="block text-[10px] font-normal">예약을 옮긴 것</span>}
                    {r.amount < 0 && <span className="block text-[10px] font-normal">당김 할인</span>}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td colSpan={4} className="pt-2 text-right text-stone-600">합계(새 손님 매출 − 당김 할인)</td>
                <td className="pt-2 text-right text-sm font-bold tabular-nums">{won(net)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
        <p className="mt-3 flex items-start gap-1.5 rounded-xl bg-stone-50 px-3 py-2 text-xs text-pretty text-stone-600">
          <UserX className="mt-px size-3.5 shrink-0" aria-hidden />
          노쇼 {noShows}건은 자동 판정 후 바로 타임딜로 다시 팔았어요. 노쇼가 난 칸은 이미 시작된 시간이라 대기 손님에게 옮겨 줄 수 없어서, 근처 손님이 바로 잡을 수 있는 타임딜로 열어요.
        </p>
      </section>

      <section className={`${card} p-4`} aria-label="요금제와 손익분기">
        <h3 className="text-sm font-bold">칸칸 요금제 · 몇 건이면 본전?</h3>
        <p className="mt-1 text-xs text-pretty text-stone-600">
          이 시연의 하루에만 <b className="text-stone-900">{won(net)}</b>을 되찾았어요 = Basic 월 요금의 <b className="text-stone-900">{Math.round((net / basic) * 100)}%</b>.
        </p>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[26rem] text-left text-xs">
            <caption className="sr-only">요금제별 월 요금과 손익분기 회수 건수</caption>
            <thead className="text-stone-500">
              <tr className="border-b border-stone-200">
                <th scope="col" className="py-1.5 pr-2 font-semibold">플랜</th>
                <th scope="col" className="py-1.5 pr-2 font-semibold">월 요금</th>
                <th scope="col" className="py-1.5 pr-2 font-semibold">태블릿</th>
                <th scope="col" className="py-1.5 pr-2 text-right font-semibold">회수 1건 5만 원이면</th>
                <th scope="col" className="py-1.5 text-right font-semibold">이 연습실(1시간 {won(story.hourlyPrice)})</th>
              </tr>
            </thead>
            <tbody>
              {PLANS.map((p) => (
                <tr key={p.key} className="border-b border-stone-100 align-top">
                  <th scope="row" className="py-2 pr-2 text-left">
                    <span className="font-bold">{p.name}</span>
                    <span className="block text-[11px] font-normal text-pretty text-stone-500">{p.pitch}</span>
                  </th>
                  <td className="py-2 pr-2 font-semibold whitespace-nowrap tabular-nums">
                    {p.monthly ? won(p.monthly) : '별도 견적'}
                    {p.monthly && (
                      <span className={`block text-[10px] font-normal ${savingsVsMarket(p.monthly) > 0 ? 'text-teal-800' : 'text-stone-500'}`}>
                        {savingsVsMarket(p.monthly) > 0 ? `비교 기준보다 ${Math.round(savingsVsMarket(p.monthly))}% 낮음` : `비교 기준보다 ${Math.round(-savingsVsMarket(p.monthly))}% 높음`}
                      </span>
                    )}
                  </td>
                  <td className="py-2 pr-2 whitespace-nowrap">
                    <span className="tabular-nums">{p.key === 'custom' ? '협의' : `${p.tablets}대`}</span>
                  </td>
                  <td className="py-2 pr-2 text-right font-semibold tabular-nums">{p.monthly ? `${breakEven(p.monthly, PROPOSAL_PER_RECOVERY)}건` : '—'}</td>
                  <td className="py-2 text-right font-semibold tabular-nums">{p.monthly ? `${breakEven(p.monthly, story.hourlyPrice)}건` : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-[11px] text-pretty text-stone-500">
          회수 1건 매출이 5만 원이면 월 2~3건으로 이용료를 메워요. 단가가 낮은 업종(연습실 1시간 {won(story.hourlyPrice)})은 월 4~8건이 필요해요. 비교 기준 = {MARKET_REF.label}.
          스크린골프 Premium은 프런트 1대 + 운영·체크인 1대 구성.
        </p>
        <h4 className="mt-4 text-xs font-bold text-stone-700">부가 상품</h4>
        <ul className="mt-1.5 grid gap-1.5 sm:grid-cols-2">
          {ADDONS.map((a) => (
            <li key={a.key} className="rounded-xl bg-stone-50 px-3 py-2 text-xs">
              <p className="flex justify-between gap-2 font-semibold">
                {a.name}
                <span className="text-right text-stone-700 tabular-nums">{a.price}</span>
              </p>
              <p className="text-[11px] text-stone-500">{a.note}</p>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

const card = 'rounded-[20px] bg-white shadow-[0_1px_2px_rgba(28,25,23,0.05),0_8px_24px_-16px_rgba(28,25,23,0.18)] ring-1 ring-stone-200/70';

function Tile({ Icon, label, value, accent }: { Icon: typeof Hand; label: string; value: string; accent?: boolean }) {
  return (
    <li className={`rounded-2xl px-3 py-2.5 ${accent ? 'bg-teal-50 ring-1 ring-teal-100' : 'bg-stone-50'}`}>
      <p className="flex items-center gap-1 text-xs text-stone-500">
        <Icon className="size-3.5" aria-hidden />
        {label}
      </p>
      <p className={`text-lg leading-tight font-bold ${accent ? 'text-teal-900' : ''}`}>{value}</p>
    </li>
  );
}
