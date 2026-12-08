'use client';
// 데모 시계 표시: 서버가 준 시각에서 출발해, 재생 중이면 1초마다 흘러간다.
import { useEffect, useState } from 'react';

const fmt = (t: number) => {
  const d = new Date(t + 9 * 3_600_000);
  const p = (n: number) => String(n).padStart(2, '0');
  const w = ['일', '월', '화', '수', '목', '금', '토'][d.getUTCDay()];
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()}(${w}) ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())}`;
};

export function LiveClock({ now, frozen }: { now: number; frozen: boolean }) {
  const [base] = useState(() => ({ server: now, client: Date.now() }));
  const [t, setT] = useState(now);
  useEffect(() => {
    setT(now);
    if (frozen) return;
    const start = { server: now, client: Date.now() };
    const id = setInterval(() => setT(start.server + (Date.now() - start.client)), 1000);
    return () => clearInterval(id);
  }, [now, frozen, base]);
  return (
    <span className="font-mono tabular-nums" suppressHydrationWarning>
      {fmt(t)}
    </span>
  );
}
