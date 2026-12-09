// 사장님 "한눈에 보는 흐름": 실제 서비스 함수로 A~E 손님 시나리오를 돌려 단계별 스냅샷을 만든다.
import { describe, expect, it } from 'vitest';
import { buildOwnerStory } from '@/lib/service/story';

const story = buildOwnerStory();
const room = (name: string) => story.resources.find((r) => r.name === name)!.id;
const step = (key: string) => story.steps.find((s) => s.key === key)!;
const who = (s: ReturnType<typeof step>, r: string, h: number) =>
  s.blocks.find((b) => b.resourceId === room(r) && new Date(b.startAt + 9 * 3600e3).getUTCHours() === h)?.who ?? null;

describe('buildOwnerStory', () => {
  it('손님 5명(A~E)과 8단계를 순서대로 만든다', () => {
    expect(story.cast.map((c) => c.letter)).toEqual(['A', 'B', 'C', 'D', 'E']);
    expect(story.steps.map((s) => s.key)).toEqual(['A-book', 'B-book', 'C-book', 'D-book', 'E-wait', 'A-cancel', 'D-move', 'E-fill']);
  });

  it('D는 C룸 15시를 예약(1순위)하면서 A룸 15시를 2순위로 걸어 둔다', () => {
    const s = step('D-book');
    expect(who(s, 'C룸', 15)).toBe('D');
    expect(s.waits).toEqual([expect.objectContaining({ who: 'D', rank: 2, resourceId: room('A룸') })]);
    expect(s.waits[0].sourceResourceId).toBe(room('C룸'));
  });

  it('A가 취소하면 A룸 15시가 공실이 되고 2순위 대기자 D에게 문자가 간다', () => {
    const s = step('A-cancel');
    expect(who(s, 'A룸', 15)).toBeNull();
    expect(s.vacancies).toEqual([expect.objectContaining({ resourceId: room('A룸'), stage: 'RANK2' })]);
    expect(s.offers).toEqual([expect.objectContaining({ who: 'D', resourceId: room('A룸') })]);
    expect(s.sms.map((m) => [m.to, m.kind])).toContainEqual(['D', 'OFFER']);
  });

  it('D가 옮기면 A룸 15시는 채워지고 D의 C룸 15시가 다시 열려 1순위 대기자 E에게 문자가 간다', () => {
    const s = step('D-move');
    expect(who(s, 'A룸', 15)).toBe('D');
    expect(who(s, 'C룸', 15)).toBeNull();
    expect(s.vacancies).toEqual([expect.objectContaining({ resourceId: room('C룸'), reason: 'RANK_MOVED', stage: 'RANK1' })]);
    expect(s.sms.map((m) => [m.to, m.kind])).toContainEqual(['E', 'OFFER']);
    expect(s.kpi.filled).toBe(1);
  });

  it('E가 확정하면 열린 칸이 모두 다시 채워지고 대기·제안이 남지 않는다', () => {
    const s = step('E-fill');
    expect([who(s, 'A룸', 15), who(s, 'B룸', 15), who(s, 'A룸', 16), who(s, 'C룸', 15)]).toEqual(['D', 'B', 'C', 'E']);
    expect(s.vacancies).toEqual([]);
    expect(s.waits).toEqual([]);
    expect(s.offers).toEqual([]);
    expect(s.kpi).toMatchObject({ booked: 4, filled: 2 });
  });

  it('요금은 다시 채운 칸 수가 아니라 새 손님으로 늘어난 예약에만 매긴다', () => {
    // D가 옮긴 것은 예약 수가 그대로라 0원, E가 들어와야 1건
    expect(step('D-move').kpi).toMatchObject({ filled: 1, billable: 0, fee: 0 });
    expect(step('E-fill').kpi).toMatchObject({ filled: 2, billable: 1, fee: 1000 });
    // 사장님 예약 페이지로 직접 받은 A~D의 예약은 0원
    expect(step('D-book').kpi).toMatchObject({ billable: 0, fee: 0 });
  });

  it('모든 단계에 사장님 시점 설명이 있다', () => {
    for (const s of story.steps) {
      expect(s.title.length).toBeGreaterThan(0);
      expect(s.owner.length).toBeGreaterThan(0);
    }
  });

  it('단계마다 행동한 손님의 휴대폰 화면 장면이 순서대로 있다', () => {
    const kinds = (k: string) => step(k).scenes.map((sc) => `${sc.who}:${sc.kind}`);
    expect(kinds('A-book')).toEqual(['A:grid', 'A:book', 'A:done']);
    expect(kinds('D-book')).toEqual(['D:grid', 'D:book', 'D:done']);
    expect(kinds('E-wait')).toEqual(['E:grid', 'E:wait', 'E:done']);
    expect(kinds('A-cancel')).toEqual(['A:me', 'A:done', 'D:sms']);
    expect(kinds('D-move')).toEqual(['D:offer', 'D:done', 'E:sms']);
    expect(kinds('E-fill')).toEqual(['E:offer', 'E:done']);
  });

  it('D의 예약 장면은 C룸 15시가 1순위, A룸 15시가 2순위다', () => {
    const book = step('D-book').scenes.find((sc) => sc.kind === 'book');
    expect(book).toMatchObject({ resourceId: room('C룸'), rank2: { resourceId: room('A룸') } });
  });

  it('시간표 장면은 행동 직전 시간표(마감 여부)를 담는다', () => {
    const grid = step('D-book').scenes[0];
    expect(grid.kind === 'grid' && grid.taken.some((t) => t.resourceId === room('A룸'))).toBe(true);
    const egrid = step('E-wait').scenes[0];
    expect(egrid.kind === 'grid' && egrid.taken.length).toBe(4);
  });

  it('문자 장면은 실제 발송된 제안 문자 본문을 쓴다', () => {
    const sms = step('A-cancel').scenes.find((sc) => sc.kind === 'sms');
    expect(sms && sms.kind === 'sms' && sms.body).toMatch(/자리가 났어요/);
  });
});
