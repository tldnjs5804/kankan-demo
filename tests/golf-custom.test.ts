// Custom 플랜(스크린골프 타석·장비 배정): 공통 엔진(손님이 고른 룸 고정) vs 맞춤 배정 엔진
import { describe, expect, it } from 'vitest';
import {
  GOLF_BAYS,
  GOLF_STOCK,
  assignBays,
  buildGolfStory,
  clubUsage,
  placeBefore,
  placeAfter,
  type GolfBooking,
  type GolfRequest,
} from '@/lib/custom/golf';

const req = (o: Partial<GolfRequest> & Pick<GolfRequest, 'id' | 'start'>): GolfRequest => ({
  name: `손님${o.id}`,
  party: 2,
  hand: 'R',
  hours: 2,
  rent: {},
  pick: 1,
  ...o,
});

describe('assignBays: 조건을 지키며 낭비가 가장 적은 배정', () => {
  it('2인 우타 손님은 일반룸(1번)에 배정하고 좌타룸·대형룸을 아껴 둔다', () => {
    const a = assignBays(GOLF_BAYS, [req({ id: 'a', start: 18 })]);
    expect(a).toEqual({ a: 1 });
  });

  it('좌타 손님은 좌·우타 겸용 룸에만 배정한다', () => {
    const a = assignBays(GOLF_BAYS, [req({ id: 'a', start: 18, hand: 'L', party: 1 })]);
    expect(a).toEqual({ a: 2 });
  });

  it('인원이 룸 정원보다 많으면 그 룸에 배정하지 않는다', () => {
    const a = assignBays(GOLF_BAYS, [req({ id: 'a', start: 18, party: 6 })]);
    expect(a).toEqual({ a: 3 });
  });

  it('새 예약을 받기 위해 아직 시작 전인 예약을 다른 룸으로 옮긴다', () => {
    const prev = { a: 2 };
    const a = assignBays(GOLF_BAYS, [req({ id: 'a', start: 19 }), req({ id: 'b', start: 19, hand: 'L', party: 1 })], prev);
    expect(a?.b).toBe(2);
    expect(a?.a).not.toBe(2);
  });

  it('비용이 같다면 기존 배정을 유지한다(불필요한 이동 없음)', () => {
    const a = assignBays(GOLF_BAYS, [req({ id: 'a', start: 18 }), req({ id: 'b', start: 18 })], { a: 1, b: 2 });
    expect(a).toEqual({ a: 1, b: 2 });
  });

  it('어떤 배정으로도 수용할 수 없으면 null', () => {
    const rs = [req({ id: 'a', start: 18, party: 6 }), req({ id: 'b', start: 19, party: 7 })];
    expect(assignBays(GOLF_BAYS, rs)).toBeNull();
  });
});

describe('clubUsage: 시간대별 대여 클럽 사용량', () => {
  it('겹치는 시간의 대여 수량을 더한다', () => {
    const bs: GolfBooking[] = [
      { ...req({ id: 'a', start: 19, rent: { M: 2 } }), bay: 1 },
      { ...req({ id: 'b', start: 20, rent: { M: 1, L: 1 } }), bay: 2 },
    ];
    const u = clubUsage(bs, 17, 23);
    expect(u.M).toEqual([0, 0, 2, 3, 1, 0]);
    expect(u.L).toEqual([0, 0, 0, 1, 1, 0]);
  });
});

describe('placeBefore: 공통 엔진은 손님이 고른 룸을 그대로 고정한다', () => {
  it('좌타 손님이 우타 전용 룸을 골라도 받아 주고, 현장 문제로 표시한다', () => {
    const r = placeBefore(GOLF_BAYS, GOLF_STOCK, [], req({ id: 'a', start: 19, hand: 'L', party: 1, pick: 1 }));
    expect(r.outcome).toBe('HAND_MISMATCH');
    expect(r.bookings[0].bay).toBe(1);
  });

  it('고른 룸이 차 있으면 정원이 되는 첫 빈 룸, 없으면 거절', () => {
    const first = placeBefore(GOLF_BAYS, GOLF_STOCK, [], req({ id: 'a', start: 19, party: 2, pick: 3 }));
    expect(first.bookings[0].bay).toBe(3);
    const group = placeBefore(GOLF_BAYS, GOLF_STOCK, first.bookings, req({ id: 'b', start: 20, party: 6, pick: 3 }));
    expect(group.outcome).toBe('REJECTED');
    expect(group.bookings).toHaveLength(1);
  });

  it('재고를 보지 않고 받은 뒤 대여 클럽이 모자라면 장비 부족으로 표시한다', () => {
    const one = placeBefore(GOLF_BAYS, GOLF_STOCK, [], req({ id: 'a', start: 19, rent: { M: 2 }, pick: 1 }));
    const two = placeBefore(GOLF_BAYS, GOLF_STOCK, one.bookings, req({ id: 'b', start: 20, rent: { M: 2 }, pick: 2 }));
    expect(two.outcome).toBe('CLUB_SHORT');
    expect(two.short).toEqual({ M: 1 });
  });

  it('이미 재고를 넘긴 상태에서 들어온 예약은 자기가 빌린 수량만큼만 부족으로 센다', () => {
    const one = placeBefore(GOLF_BAYS, GOLF_STOCK, [], req({ id: 'a', start: 19, rent: { M: 3 }, pick: 1 }));
    const two = placeBefore(GOLF_BAYS, GOLF_STOCK, one.bookings, req({ id: 'b', start: 20, rent: { M: 2 }, pick: 2 }));
    const three = placeBefore(GOLF_BAYS, GOLF_STOCK, two.bookings, req({ id: 'c', start: 20, rent: { M: 1 }, pick: 3 }));
    expect(two.short).toEqual({ M: 2 });
    expect(three.short).toEqual({ M: 1 });
  });
});

describe('placeAfter: 맞춤 배정 엔진', () => {
  it('들어갈 자리가 있으면 바로 확정하고, 옮겨진 예약을 알려 준다', () => {
    const one = placeAfter(GOLF_BAYS, GOLF_STOCK, [], req({ id: 'a', start: 19 }));
    const two = placeAfter(GOLF_BAYS, GOLF_STOCK, one.bookings, req({ id: 'b', start: 19, hand: 'L', party: 1 }));
    expect(one.outcome).toBe('OK');
    expect(two.outcome).toBe('OK');
    expect(two.bookings.find((b) => b.id === 'b')?.bay).toBe(2);
    expect(two.moved).toEqual([]); // a는 1번에 있어서 옮길 필요 없음
  });

  it('타석이나 클럽이 모자라면 가까운 시간을 제안한다(+1시간 우선)', () => {
    const one = placeAfter(GOLF_BAYS, GOLF_STOCK, [], req({ id: 'a', start: 19, rent: { M: 3 } }));
    const two = placeAfter(GOLF_BAYS, GOLF_STOCK, one.bookings, req({ id: 'b', start: 20, rent: { M: 1 } }));
    expect(two.outcome).toBe('SHIFTED');
    expect(two.bookings.find((b) => b.id === 'b')?.start).toBe(21);
  });
});

describe('buildGolfStory: 시연 시나리오', () => {
  const story = buildGolfStory();
  const last = story.steps.at(-1)!;

  it('5건 예약 요청 뒤 요약 단계가 있다', () => {
    expect(story.steps).toHaveLength(6);
  });

  it('적용 전: 좌타 불일치 1, 단체 거절 1, 장비 부족 1', () => {
    expect(last.before.kpi).toMatchObject({ accepted: 4, rejected: 1, issues: 2 });
  });

  it('적용 후: 5건 모두 수용, 현장 문제 0, 클럽은 어느 시간에도 재고를 넘지 않는다', () => {
    expect(last.after.kpi).toMatchObject({ accepted: 5, rejected: 0, issues: 0 });
    for (const k of ['M', 'L'] as const) {
      for (const n of last.after.clubs[k]) expect(n).toBeLessThanOrEqual(GOLF_STOCK[k]);
    }
  });

  it('적용 후 매출이 적용 전보다 많다', () => {
    expect(last.after.kpi.revenue).toBe(380_000);
    expect(last.before.kpi.revenue).toBe(190_000);
  });

  it('단체 예약 단계에서 시작 전 예약 2건을 연쇄로 옮겨 대형룸을 비운다', () => {
    const group = story.steps[3];
    expect(group.after.outcome).toBe('OK');
    expect(group.after.moved).toHaveLength(2);
    expect(group.before.outcome).toBe('REJECTED');
  });
});
