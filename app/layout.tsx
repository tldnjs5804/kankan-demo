import type { Metadata, Viewport } from 'next';
import { Toaster } from 'sonner';
import { DemoBar } from '@/components/DemoBar';
import './globals.css';

export const metadata: Metadata = {
  title: '칸칸 데모 — 빈 칸을 다시 채우는 예약',
  description: '연습실·미용실·식당의 공실 처리 규칙 데모',
};
export const viewport: Viewport = { width: 'device-width', initialScale: 1 };
export const dynamic = 'force-dynamic';

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ko">
      <body>
        <DemoBar />
        {children}
        <Toaster position="top-center" richColors closeButton toastOptions={{ style: { fontFamily: 'inherit' } }} />
      </body>
    </html>
  );
}
