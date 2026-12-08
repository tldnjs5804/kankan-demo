// 모든 화면 상단의 데모 바: 데모 시계와 조작 버튼, 문자함 바로가기.
import Link from 'next/link';
import { clockAction } from '@/app/actions';
import { fmtDateTime } from '@/lib/format';
import { db, demoPanel, sync } from '@/lib/service';
import { LiveClock } from './LiveClock';

export function DemoBar() {
  const d = db();
  sync(d);
  const { clock, nextEvent } = demoPanel(d);
  const unread = (d.prepare('SELECT COUNT(*) n FROM message').get() as { n: number }).n;
  const b = 'min-h-8 rounded-md px-2 text-xs font-semibold text-stone-100 hover:bg-white/15';
  return (
    <div className="sticky top-0 z-30 bg-stone-900 text-stone-100">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-3 gap-y-1 px-3 py-1.5 text-xs">
        <Link href="/demo" className="font-bold tracking-tight text-teal-300">
          칸칸 데모
        </Link>
        <span className="flex items-center gap-1.5">
          <span className={`inline-block size-1.5 rounded-full ${clock.frozen ? 'bg-amber-400' : 'bg-emerald-400'}`} aria-hidden />
          <span className="sr-only">데모 시각</span>
          <LiveClock now={clock.now} frozen={clock.frozen} />
          <span className="text-stone-400">{clock.frozen ? '정지' : '재생'}</span>
        </span>
        <form action={clockAction} className="flex items-center gap-0.5">
          <button name="op" value="10" className={b}>+10분</button>
          <button name="op" value="60" className={b}>+1시간</button>
          <button name="op" value="next" className={b} title={nextEvent ? `다음 이벤트: ${fmtDateTime(nextEvent)}` : '예정된 이벤트 없음'}>
            다음 이벤트{nextEvent ? ` (${fmtDateTime(nextEvent).split(' ')[1]})` : ''}
          </button>
          <button name="op" value={clock.frozen ? 'play' : 'freeze'} className={b}>
            {clock.frozen ? '재생' : '정지'}
          </button>
        </form>
        <nav className="ml-auto flex items-center gap-3 text-stone-300">
          <Link href="/demo#inbox" className="hover:text-white">문자함 {unread}</Link>
          <Link href="/owner" className="hover:text-white">사장님</Link>
          <Link href="/" className="hover:text-white">처음</Link>
        </nav>
      </div>
    </div>
  );
}
