// 모든 화면 상단의 데모 바: 데모 시계와 조작 버튼, 문자함 바로가기. 모바일에서는 스크롤과 함께 올라가고, 넓은 화면에서는 고정된다.
import { FastForward, Home, Inbox, Pause, Play, Plus, Puzzle, SkipForward, Store } from 'lucide-react';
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
  const b =
    'inline-flex min-h-8 items-center gap-1 rounded-lg px-2 text-xs font-semibold text-stone-200 transition-[background-color,color] duration-150 hover:bg-white/10 hover:text-white';
  return (
    <div className="z-30 bg-stone-950 text-stone-100 sm:sticky sm:top-0 sm:h-10">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-2 gap-y-1 px-3 py-1 text-xs sm:h-10 sm:flex-nowrap sm:py-0">
        <Link href="/demo" className="mr-1 font-bold tracking-tight text-teal-300">
          칸칸 데모
        </Link>
        <span className="flex items-center gap-1.5 rounded-lg bg-white/5 px-2 py-1 font-mono">
          <span className={`inline-block size-1.5 rounded-full ${clock.frozen ? 'bg-amber-400' : 'animate-pulse bg-emerald-400'}`} aria-hidden />
          <span className="sr-only">데모 시각</span>
          <LiveClock now={clock.now} frozen={clock.frozen} />
        </span>
        <form action={clockAction} className="flex items-center">
          <button name="op" value="10" className={b} aria-label="+10분">
            <Plus className="size-3" aria-hidden />
            10분
          </button>
          <button name="op" value="60" className={b} aria-label="+1시간">
            <FastForward className="size-3" aria-hidden />
            1시간
          </button>
          <button name="op" value="next" className={b} title={nextEvent ? `다음 이벤트: ${fmtDateTime(nextEvent)}` : '예정된 이벤트 없음'}>
            <SkipForward className="size-3" aria-hidden />
            다음 이벤트{nextEvent ? ` ${fmtDateTime(nextEvent).split(' ')[1]}` : ''}
          </button>
          <button name="op" value={clock.frozen ? 'play' : 'freeze'} className={b} aria-label={clock.frozen ? '재생' : '정지'}>
            {clock.frozen ? <Play className="size-3" aria-hidden /> : <Pause className="size-3" aria-hidden />}
          </button>
        </form>
        <nav className="ml-auto flex items-center gap-0.5 text-stone-300">
          <Link href="/demo#inbox" className={b}>
            <Inbox className="size-3.5" aria-hidden />
            문자함 <span className="rounded-full bg-teal-500/20 px-1.5 text-[10px] text-teal-200 tabular-nums">{unread}</span>
          </Link>
          <Link href="/custom" className={b}>
            <Puzzle className="size-3.5" aria-hidden />
            Custom
          </Link>
          <Link href="/owner" className={b}>
            <Store className="size-3.5" aria-hidden />
            사장님
          </Link>
          <Link href="/" className={b} aria-label="처음">
            <Home className="size-3.5" aria-hidden />
          </Link>
        </nav>
      </div>
    </div>
  );
}
