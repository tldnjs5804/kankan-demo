import { redirect } from 'next/navigation';
import { dayKey } from '@/lib/format';

/** 예전 대기 등록 주소: 대기는 이제 예약 화면의 바텀시트에서 건다. 날짜를 유지해 그쪽으로 보낸다. */
export default async function WaitlistRedirect({ params, searchParams }: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ t?: string; src?: string }>;
}) {
  const { slug } = await params;
  const { t, src } = await searchParams;
  const qs = new URLSearchParams();
  if (t && Number.isFinite(Number(t))) qs.set('d', dayKey(Number(t)));
  if (src && /^\d+$/.test(src)) qs.set('change', src);
  redirect(`/s/${encodeURIComponent(slug)}${qs.size ? `?${qs}` : ''}`);
}
