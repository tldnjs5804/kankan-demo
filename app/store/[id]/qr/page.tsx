import Link from 'next/link';
import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import QRCode from 'qrcode';
import { AutoRefresh } from '@/components/AutoRefresh';
import { QR_PERIOD, qrWindow } from '@/lib/engine';
import { fmtClock } from '@/lib/format';
import { clockState, db, qrView, sync } from '@/lib/service';

/** 매장 비치 기기용 체크인 QR. 토큰은 30초마다 바뀐다(데모 시계 기준). */
export default async function QrPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const d = db();
  const now = sync(d);
  const view = qrView(d, Number(id), now);
  if (!view) notFound();
  const h = await headers();
  const origin = `${h.get('x-forwarded-proto') ?? 'http'}://${h.get('host')}`;
  const url = `${origin}/checkin?token=${encodeURIComponent(view.token)}`;
  const svg = await QRCode.toString(url, { type: 'svg', margin: 1, width: 280 });
  const frozen = clockState(d).frozen;
  const leftSec = Math.ceil(((qrWindow(now) + 1) * QR_PERIOD - now) / 1000);

  return (
    <main className="mx-auto flex max-w-md flex-col items-center px-4 py-8 text-center">
      <AutoRefresh ms={5000} />
      <p className="text-xs font-semibold text-stone-500">{view.store.vertical.label} 체크인</p>
      <h1 className="text-xl font-bold tracking-tight">{view.store.name}</h1>
      <p className="mt-1 text-sm text-stone-600">휴대폰 카메라로 스캔해 체크인하세요</p>
      <div className="mt-6 rounded-2xl bg-white p-4 ring-1 ring-stone-200" role="img" aria-label="체크인 QR 코드" dangerouslySetInnerHTML={{ __html: svg }} />
      <p className="mt-4 font-mono text-xs text-stone-500" suppressHydrationWarning>
        {fmtClock(now)} · {frozen ? '시계 정지 중이라 QR이 바뀌지 않아요' : `${leftSec}초 후 새 QR`}
      </p>
      <Link href={`/checkin?token=${encodeURIComponent(view.token)}`} className="mt-4 text-sm font-semibold text-teal-800 underline">
        (데모) 이 QR을 스캔한 것처럼 열기
      </Link>
      <p className="mt-2 max-w-xs break-all font-mono text-[10px] text-stone-400">{view.token}</p>
    </main>
  );
}
