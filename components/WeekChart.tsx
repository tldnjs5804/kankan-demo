'use client';
// 사장님 앱: 이번 주 요일별 "공실 발생" vs "다시 채움" 막대 차트. 색은 검증 스크립트를 통과한 2색(주황=발생, 청록=채움).
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

export type WeekPoint = { label: string; vacancies: number | null; filled: number | null; today: boolean };

const C = { vacancies: '#ea580c', filled: '#0d9488' } as const;
const NAME = { vacancies: '공실 발생', filled: '다시 채움' } as const;

export function WeekChart({ data }: { data: WeekPoint[] }) {
  const max = Math.max(2, ...data.map((d) => d.vacancies ?? 0));
  return (
    <figure className="h-full">
      <ul className="mb-1 flex justify-end gap-3 text-xs text-stone-600" aria-hidden>
        {(['vacancies', 'filled'] as const).map((k) => (
          <li key={k} className="flex items-center gap-1.5">
            <span className="size-2 rounded-full" style={{ background: C[k] }} />
            {NAME[k]}
          </li>
        ))}
      </ul>
      <div className="h-44" aria-hidden>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 8, right: 4, bottom: 0, left: -24 }} barGap={2} barCategoryGap="28%">
            <CartesianGrid vertical={false} stroke="#e7e5e4" strokeDasharray="0" />
            <XAxis
              dataKey="label"
              tickLine={false}
              axisLine={false}
              tick={({ x, y, payload, index }) => (
                <text x={x} y={Number(y) + 12} textAnchor="middle" fontSize={11} fontWeight={data[index]?.today ? 700 : 500} fill={data[index]?.today ? '#1c1917' : '#78716c'}>
                  {payload.value}
                  {data[index]?.today ? ' (오늘)' : ''}
                </text>
              )}
            />
            <YAxis allowDecimals={false} domain={[0, max]} tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: '#a8a29e' }} width={40} />
            <Tooltip
              cursor={{ fill: 'rgba(120,113,108,0.08)', radius: 6 }}
              contentStyle={{ borderRadius: 12, border: '1px solid #e7e5e4', boxShadow: '0 8px 24px -12px rgba(28,25,23,0.25)', fontSize: 12 }}
              labelStyle={{ color: '#1c1917', fontWeight: 700 }}
              itemStyle={{ color: '#44403c' }}
              formatter={(v, n) => [v == null ? '—' : `${v}건`, NAME[n as keyof typeof NAME] ?? String(n)]}
            />
            <Bar dataKey="vacancies" fill={C.vacancies} radius={[4, 4, 0, 0]} maxBarSize={18} isAnimationActive />
            <Bar dataKey="filled" fill={C.filled} radius={[4, 4, 0, 0]} maxBarSize={18} isAnimationActive />
          </BarChart>
        </ResponsiveContainer>
      </div>
      <table className="sr-only">
        <caption>이번 주 요일별 공실 발생과 다시 채운 건수</caption>
        <thead>
          <tr><th>요일</th><th>공실 발생</th><th>다시 채움</th></tr>
        </thead>
        <tbody>
          {data.map((d) => (
            <tr key={d.label}><td>{d.label}</td><td>{d.vacancies ?? '-'}</td><td>{d.filled ?? '-'}</td></tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}
