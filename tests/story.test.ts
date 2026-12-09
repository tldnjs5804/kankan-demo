// 사장님 "한눈에 보는 칸칸": 실제 서비스 함수로 연습실의 하루(예약 → 연쇄 회수 → 재확인 → 당김·타임딜 → 체크인·노쇼)를 돌린다.
import { describe, expect, it } from 'vitest';
import { STORY_CHAPTERS, buildOwnerStory } from '@/lib/service/story';

const story = buildOwnerStory();
const room = (name: string) => story.resources.find((r) => r.name === name)!.id;
const step = (key: string) => story.steps.find((s) => s.key === key)!;
const hourOf = (t: number) => new Date(t + 9 * 3600e3).getUTCHours();
const block = (s: ReturnType<typeof step>, r: string, h: number) => s.blocks.find((b) => b.resourceId === room(r) && hourOf(b.startAt) === h) ?? null;
const who = (s: ReturnType<typeof step>, r: string, h: number) => block(s, r, h)?.who ?? null;
const kinds = (k: string) => step(k).scenes.map((sc) => `${sc.who}:${sc.kind}`);

describe('buildOwnerStory: 하루 흐름', () => {
  it('손님 9명(A~I)과 챕터 순서대로 단계를 만든다', () => {
    expect(story.cast.map((c) => c.letter)).toEqual(['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I']);
    expect(story.steps.map((s) => s.key)).toEqual([
      'A-book', 'B-book', 'C-book', 'D-book', 'E-wait', 'FG-book',
      'A-cancel', 'D-move', 'E-fill',
      'B-reconfirm', 'B-autocancel',
      'F-pull', 'H-deal',
      'C-yes', 'checkin', 'G-noshow', 'I-deal',
    ]);
    // 챕터는 제안서 플로우 순서로만 이어진다(되돌아가지 않음)
    const order = STORY_CHAPTERS.map((c) => c.key);
    const seq = story.steps.map((s) => order.indexOf(s.chapter));
    expect(seq).toEqual([...seq].sort((a, b) => a - b));
    expect(new Set(story.steps.map((s) => s.chapter))).toEqual(new Set(order));
    // 시계는 앞으로만 간다
    const times = story.steps.map((s) => s.now);
    expect(times).toEqual([...times].sort((a, b) => a - b));
  });

  it('모든 단계에 사장님 시점 설명과 손님 화면 장면이 있다', () => {
    for (const s of story.steps) {
      expect(s.title.length).toBeGreaterThan(0);
      expect(s.owner.length).toBeGreaterThan(0);
      expect(s.scenes.length).toBeGreaterThan(0);
    }
  });

  it('시간표 장면은 행동 직전 시간표(마감 여부)를 담는다', () => {
    const grid = step('D-book').scenes[0];
    expect(grid.kind === 'grid' && grid.taken.some((t) => t.resourceId === room('A룸'))).toBe(true);
    const egrid = step('E-wait').scenes[0];
    expect(egrid.kind === 'grid' && egrid.taken.length).toBe(4);
  });
});

describe('빈자리 연쇄 회수(A~E)', () => {
  it('D는 C룸 15시를 예약(1순위)하면서 A룸 15시를 2순위로 걸어 둔다', () => {
    const s = step('D-book');
    expect(who(s, 'C룸', 15)).toBe('D');
    expect(s.waits).toEqual([expect.objectContaining({ who: 'D', rank: 2, resourceId: room('A룸') })]);
    expect(s.waits[0].sourceResourceId).toBe(room('C룸'));
    const book = s.scenes.find((sc) => sc.kind === 'book');
    expect(book).toMatchObject({ resourceId: room('C룸'), rank2: { resourceId: room('A룸') } });
  });

  it('A가 취소하면 A룸 15시가 공실이 되고 2순위 대기자 D 한 명에게만 문자가 간다', () => {
    const s = step('A-cancel');
    expect(who(s, 'A룸', 15)).toBeNull();
    expect(s.gone).toContainEqual(expect.objectContaining({ who: 'A', why: 'CANCEL' }));
    expect(s.vacancies).toEqual([expect.objectContaining({ resourceId: room('A룸'), stage: 'RANK2' })]);
    expect(s.offers).toEqual([expect.objectContaining({ who: 'D', resourceId: room('A룸'), pull: false })]);
    expect(kinds('A-cancel')).toEqual(['A:me', 'A:done', 'D:sms']);
    const sms = s.scenes.find((sc) => sc.kind === 'sms');
    expect(sms && sms.kind === 'sms' && sms.body).toMatch(/자리가 났어요/);
  });

  it('D가 옮기면 원래 칸이 다시 열려 1순위 대기자 E에게 문자가 가고, E가 확정하면 모두 찬다', () => {
    const m = step('D-move');
    expect(block(m, 'A룸', 15)).toMatchObject({ who: 'D', kind: 'moved' });
    expect(m.vacancies).toEqual([expect.objectContaining({ resourceId: room('C룸'), reason: 'RANK_MOVED', stage: 'RANK1' })]);
    expect(kinds('D-move')).toEqual(['D:offer', 'D:done', 'E:sms']);
    const f = step('E-fill');
    expect(block(f, 'C룸', 15)).toMatchObject({ who: 'E', kind: 'waitlist' });
    expect(f.vacancies).toEqual([]);
    expect(f.waits).toEqual([]);
    expect(f.kpi).toMatchObject({ filled: 2, open: 0 });
  });

  it('되찾은 매출은 새 손님만 센다: D의 이동은 0원, E가 들어와야 1시간 매출', () => {
    expect(step('D-move').kpi.recovered).toBe(0);
    expect(step('E-fill').kpi.recovered).toBe(story.hourlyPrice);
    expect(step('D-book').kpi.recovered).toBe(0);
  });
});

describe('노쇼 예방: 재확인', () => {
  it('15시 2시간 전 B에게 재확인 문자, 응답이 없으면 자동 취소하고 같은 방 저녁 손님 F에게 당김을 제안한다', () => {
    const r = step('B-reconfirm');
    expect(r.sms.map((m) => [m.to, m.kind])).toEqual([['B', 'RECONFIRM']]);
    expect(kinds('B-reconfirm')).toEqual(['B:sms', 'B:reconfirm']);
    const a = step('B-autocancel');
    expect(who(a, 'B룸', 15)).toBeNull();
    expect(a.gone).toContainEqual(expect.objectContaining({ who: 'B', why: 'NO_RECONFIRM' }));
    expect(a.vacancies).toEqual([expect.objectContaining({ resourceId: room('B룸'), reason: 'NO_RECONFIRM', stage: 'PULL' })]);
    expect(a.offers).toEqual([expect.objectContaining({ who: 'F', pull: true })]);
    expect(kinds('B-autocancel')).toEqual(['B:sms', 'F:sms']);
  });

  it('C는 "갈게요"로 답해 예약이 유지된다', () => {
    expect(kinds('C-yes')).toEqual(['C:sms', 'C:reconfirm', 'C:done']);
    expect(who(step('C-yes'), 'A룸', 16)).toBe('C');
  });
});

describe('유휴시간 수익화: 당김 → 타임딜', () => {
  it('F가 당김을 받아 15시로 옮기면 비게 된 20시는 연쇄 당김 없이 타임딜, H가 산다', () => {
    const p = step('F-pull');
    expect(block(p, 'B룸', 15)).toMatchObject({ who: 'F', kind: 'pulled', discountPct: 5 });
    expect(p.vacancies).toEqual([expect.objectContaining({ resourceId: room('B룸'), reason: 'PULLED_FORWARD', stage: 'TIMEDEAL' })]);
    expect(p.offers).toEqual([]);
    expect(kinds('F-pull')).toEqual(['F:pull', 'F:done']);
    const h = step('H-deal');
    expect(block(h, 'B룸', 20)).toMatchObject({ who: 'H', kind: 'timedeal' });
    expect(h.vacancies).toEqual([]);
  });

  it('당김 할인은 되찾은 매출에서 빠진다', () => {
    const price = story.hourlyPrice;
    expect(step('F-pull').kpi.recovered).toBe(price - price * 0.05);
    expect(step('H-deal').kpi.recovered).toBe(2 * price - price * 0.05);
  });
});

describe('방문 확인 · 노쇼', () => {
  it('15시 손님 D·E·F는 QR로 체크인한다', () => {
    const s = step('checkin');
    expect(['A룸', 'B룸', 'C룸'].map((r) => block(s, r, 15)?.checkedIn)).toEqual([true, true, true]);
    expect(kinds('checkin')).toEqual(['D:qr', 'D:done']);
  });

  it('G는 체크인하지 않아 노쇼 판정 → 남은 시간은 바로 타임딜 → I가 산다', () => {
    const n = step('G-noshow');
    expect(who(n, 'C룸', 17)).toBeNull();
    expect(n.gone).toContainEqual(expect.objectContaining({ who: 'G', why: 'NO_SHOW' }));
    expect(n.vacancies).toEqual([expect.objectContaining({ resourceId: room('C룸'), reason: 'NO_SHOW', stage: 'TIMEDEAL' })]);
    expect(n.sms.map((m) => [m.to, m.kind])).toContainEqual(['G', 'NOSHOW']);
    expect(n.kpi.noShows).toBe(1);
    const i = step('I-deal');
    expect(block(i, 'C룸', 17)).toMatchObject({ who: 'I', kind: 'timedeal' });
    expect(i.vacancies).toEqual([]);
  });
});

describe('하루 정산', () => {
  it('비었던 5칸을 모두 다시 채웠고, 사장님 조작은 0회다', () => {
    const s = story.summary;
    expect(s.vacancies).toBe(5);
    expect(s.filled).toBe(5);
    expect(s.ownerActions).toBe(0);
    expect(s.rows.map((r) => [r.lostBy, r.filledBy, r.via])).toEqual([
      ['A', 'D', '2순위 대기 이동'],
      ['D', 'E', '1순위 대기 확정'],
      ['B', 'F', '당김 할인'],
      ['F', 'H', '타임딜'],
      ['G', 'I', '타임딜'],
    ]);
  });

  it('되찾은 매출 = 새 손님 E·H·I의 이용 매출 − F 당김 할인, 모두 이용 완료로 확정', () => {
    const { recovered, rows } = story.summary;
    expect(recovered).toMatchObject({ count: 3, pendingCount: 0 });
    expect(recovered.net).toBe(rows.reduce((a, r) => a + r.amount, 0));
    expect(recovered.net).toBe(story.steps.at(-1)!.kpi.recovered);
  });
});
