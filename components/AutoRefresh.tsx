'use client';
// 주기적으로 서버 컴포넌트를 다시 그린다(QR 토큰 30초 갱신, 제안 남은 시간 표시 등).
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';

export function AutoRefresh({ ms }: { ms: number }) {
  const router = useRouter();
  useEffect(() => {
    const id = setInterval(() => router.refresh(), ms);
    return () => clearInterval(id);
  }, [ms, router]);
  return null;
}
