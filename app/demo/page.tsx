import Link from 'next/link';
import { clockAction, resetAction } from '@/app/actions';
import { LiveClock } from '@/components/LiveClock';
import { Badge, Empty, SectionTitle, btn, type Tone } from '@/components/ui';
import { customerLabel, fmtDateTime } from '@/lib/format';
import { SEED_PHONES, db, demoPanel, getCustomerByPhone, sync } from '@/lib/service';

const KIND: Record<string, { label: string; tone: Tone }> = {
  OFFER: { label: '자리 안내', tone: 'accent' },
  CONFIRM: { label: '확정', tone: 'checked' },
  RECONFIRM: { label: '재확인', tone: 'pending' },
  CANCEL: { label: '취소', tone: 'muted' },
  NOSHOW: { label: '노쇼', tone: 'noshow' },
};

const SCENARIOS = [
  ['1. 취소 → 1순위 대기자', '연습실 A룸 14시(마감)에 대기 등록 → 김민수(01011112222)가 취소 → 문자함 링크에서 변경 확정. 응답 없이 시간이 지나면 다음 대기자에게 넘어가요.'],
  ['2. 취소 → 뒷타임 당김', '홍길동(01044445555)이 C룸 14시를 취소 → 대기자가 없어 19시 최유진에게 5% 할인 당김 제안 → 비게 된 19시는 연쇄 당김 없이 타임딜.'],
  ['3. 재확인 무응답 자동 취소', '+1시간(13:00) → 박서연에게 당일 재확인 문자 → +10분 3번(13:30) → 자동 취소, 공실은 타임딜.'],
  ['4. 노쇼', '다음 이벤트로 13:10(식당 노쇼)·13:15(연습실 강하늘 노쇼) → 남은 시간은 타임딜. 사장님 화면에서 노쇼 판정 취소 가능.'],
  ['5. QR 체크인', '매장 QR → 체크인 화면에서 번호 입력. 시작 ±15분 안에만 되고, 1분 지난 QR은 거부돼요.'],
  ['6. 데이터 최적화 추천 적용', '칸칸 한눈에 보기 → 7장 데이터 최적화에서 "데모 매장에 적용"을 누르면 연습실 설정(재확인 시점·제안 대기시간·당김 할인율)이 바뀌어요. 사장님 앱 → 설정에서 확인하고, 같은 화면의 "기본값으로"로 되돌려요.'],
];

export default function DemoPage() {
  const d = db();
  sync(d);
  const { clock, nextEvent, stores, messages } = demoPanel(d);
  const nameOf = (phone: string) => {
    const c = getCustomerByPhone(d, phone);
    return c ? customerLabel(c.name, phone) : phone;
  };

  return (
    <main className="mx-auto grid max-w-6xl gap-6 px-4 pb-16 pt-5 lg:grid-cols-[360px_1fr]">
      <div className="grid content-start gap-4">
        <section className="rounded-xl border border-stone-200 bg-white p-4">
          <SectionTitle aside={clock.frozen ? '정지됨' : '흐르는 중'}>데모 시계</SectionTitle>
          <p className="text-2xl font-bold tabular-nums tracking-tight">
            <LiveClock now={clock.now} frozen={clock.frozen} />
          </p>
          <form action={clockAction} className="mt-3 grid grid-cols-2 gap-2">
            <button name="op" value="10" className={btn('secondary')}>+10분</button>
            <button name="op" value="60" className={btn('secondary')}>+1시간</button>
            <button name="op" value="next" className={`${btn('primary')} col-span-2`} disabled={!nextEvent}>
              다음 이벤트{nextEvent ? ` · ${fmtDateTime(nextEvent)}` : ' 없음'}
            </button>
            <button name="op" value={clock.frozen ? 'play' : 'freeze'} className={`${btn('ghost')} col-span-2`}>
              {clock.frozen ? '시계 흐르게 하기' : '시계 멈추기'}
            </button>
          </form>
        </section>

        <section className="rounded-xl border border-stone-200 bg-white p-4">
          <SectionTitle>바로가기</SectionTitle>
          <ul className="grid gap-1 text-sm">
            {stores.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center gap-x-3">
                <span className="w-14 text-xs font-semibold text-stone-500">{s.vertical.label}</span>
                <Link className="inline-flex min-h-9 items-center font-semibold text-teal-800 underline" href={`/s/${s.slug}`}>고객 사이트</Link>
                <Link className="inline-flex min-h-9 items-center font-semibold text-teal-800 underline" href={`/owner?store=${s.slug}`}>사장님</Link>
                <Link className="inline-flex min-h-9 items-center font-semibold text-teal-800 underline" href={`/store/${s.id}/qr`}>QR</Link>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs leading-relaxed text-stone-500">
            인증번호는 항상 <b>123456</b>. 시드 고객: 김민수 {SEED_PHONES.minsu} · 이지은 {SEED_PHONES.jieun} · 박서연 {SEED_PHONES.seoyeon} · 홍길동 {SEED_PHONES.gildong} · 최유진{' '}
            {SEED_PHONES.yujin} · 강하늘 {SEED_PHONES.haneul} · 오준호(노쇼 3회) {SEED_PHONES.junho}
          </p>
        </section>

        <section className="rounded-xl border border-stone-200 bg-white p-4">
          <SectionTitle>재현 시나리오</SectionTitle>
          <p className="mb-3 text-sm text-pretty text-stone-600">
            직접 해 보기 전에 전체 흐름부터 보고 싶다면{' '}
            <Link href="/owner/flow" className="font-semibold text-teal-800 underline">칸칸 한눈에 보기</Link>를 열어 보세요. 하루 흐름(예약 → 연쇄 회수 → 재확인 → 당김·타임딜 → QR·노쇼)과{' '}
            <Link href="/owner/flow?ch=settle" className="font-semibold text-teal-800 underline">정산·요금제</Link>,{' '}
            <Link href="/owner/flow?ch=insights" className="font-semibold text-teal-800 underline">데이터 최적화</Link>,{' '}
            <Link href="/owner/flow?ch=modules" className="font-semibold text-teal-800 underline">업종 모듈</Link>까지 한 화면에서 넘겨 볼 수 있어요.
          </p>
          <ol className="grid gap-2 text-sm">
            {SCENARIOS.map(([t, body]) => (
              <li key={t}>
                <b className="block">{t}</b>
                <span className="text-stone-600">{body}</span>
              </li>
            ))}
          </ol>
          <p className="mt-2 text-xs text-stone-500">자세한 순서는 README에 있어요.</p>
        </section>

        <section className="rounded-xl border border-rose-200 bg-white p-4">
          <SectionTitle>초기화</SectionTitle>
          <p className="text-xs text-stone-600">DB를 시드 상태로 되돌리고 시계를 오늘 12:00(정지)로 맞춰요.</p>
          <form action={resetAction} className="mt-3">
            <button className={btn('danger')}>시드 상태로 초기화</button>
          </form>
        </section>
      </div>

      <section id="inbox" className="scroll-mt-16">
        <SectionTitle aside={`${messages.length}건 · 최신순`}>문자함</SectionTitle>
        {messages.length === 0 ? (
          <Empty>아직 보낸 문자가 없어요.</Empty>
        ) : (
          <ul className="grid gap-2">
            {messages.map((m) => (
              <li key={m.id} className="rounded-xl border border-stone-200 bg-white px-4 py-3">
                <div className="flex flex-wrap items-center gap-2 text-xs text-stone-500">
                  <Badge tone={KIND[m.kind]?.tone ?? 'muted'}>{KIND[m.kind]?.label ?? m.kind}</Badge>
                  <span className="font-semibold text-stone-800">{nameOf(m.phone)}</span>
                  <span className="ml-auto font-mono tabular-nums">{fmtDateTime(m.sentAt)}</span>
                </div>
                <p className="mt-1.5 text-sm leading-relaxed whitespace-pre-line">{m.body}</p>
                {m.link && (
                  <Link href={m.link} className="mt-1 inline-flex min-h-9 items-center text-sm font-semibold text-teal-800 underline">
                    링크 열기 →
                  </Link>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
