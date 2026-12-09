// 업종 프로필: 같은 엔진·DB 위에서 사장님이 보는 용어, 이용 단위, 기본 설정만 바꾼다.
import type { Settings } from './engine/types';

export type VerticalKey = 'practice' | 'salon' | 'restaurant';

export interface Menu {
  name: string;
  hours: number;
}

export interface Vertical {
  key: VerticalKey;
  label: string;
  /** 예약 대상 자원 이름: 룸 / 디자이너 / 테이블 */
  resourceLabel: string;
  /** 이용 행위: 이용 / 시술 / 식사 */
  usageLabel: string;
  /** 시간 단위 선택지(시술 메뉴가 없을 때) */
  durations: number[];
  /** 미용실: 시술 메뉴가 이용 시간을 정한다 */
  menus: Menu[] | null;
  /** 식당: 인원수 입력, 테이블 수용 인원 검사 */
  partySize: boolean;
  openHour: number;
  closeHour: number;
  /** 업종별 기본 설정(공통 기본값 위에 덮어쓴다) */
  settings: Partial<Settings>;
  /** 당김 제안 문구에 쓸 혜택 설명 */
  pullBenefit: (pct: number) => string;
  /** 과금 상한(회복 매출의 10%) 계산용 시간당 단가(원). 가정값: 파일럿 매장 요금표로 바꾼다 */
  hourlyPrice: number;
}

export const VERTICALS: Record<VerticalKey, Vertical> = {
  practice: {
    key: 'practice',
    label: '연습실',
    resourceLabel: '룸',
    usageLabel: '이용',
    durations: [1, 2, 3],
    menus: null,
    partySize: false,
    openHour: 10,
    closeHour: 24,
    settings: {},
    pullBenefit: (pct) => (pct > 0 ? `현장에서 ${pct}% 할인해 드려요` : '앞당겨 이용하실 수 있어요'),
    hourlyPrice: 15_000,
  },
  salon: {
    key: 'salon',
    label: '미용실',
    resourceLabel: '디자이너',
    usageLabel: '시술',
    durations: [1, 2, 3],
    menus: [
      { name: '커트', hours: 1 },
      { name: '펌', hours: 2 },
      { name: '염색', hours: 2 },
      { name: '펌+염색', hours: 3 },
    ],
    partySize: false,
    openHour: 10,
    closeHour: 20,
    // 시술은 준비 시간이 길어 노쇼 판정을 더 빨리 하고, 재확인 문자는 저녁 7시에 보낸다
    settings: { noShowMinutes: 10, reconfirmDayBeforeHour: 19 },
    pullBenefit: (pct) => (pct > 0 ? `시술 금액에서 ${pct}% 할인해 드려요` : '앞당겨 시술받으실 수 있어요'),
    // 여성 커트 평균 19,558원(참가격, 2025-08)을 1시간 기준으로 반올림
    hourlyPrice: 20_000,
  },
  restaurant: {
    key: 'restaurant',
    label: '식당',
    resourceLabel: '테이블',
    usageLabel: '식사',
    durations: [1, 2],
    menus: null,
    partySize: true,
    openHour: 11,
    closeHour: 22,
    // 식당은 노쇼 판정 10분, 당김은 할인 없이(0%) 기준 2시간, 재확인은 3시간 전·마감 2시간 전
    settings: { noShowMinutes: 10, pullDiscountPct: 0, pullMinHours: 2, reconfirmHoursBefore: 3, reconfirmDeadlineMinutes: 120 },
    pullBenefit: (pct) => (pct > 0 ? `식사 금액에서 ${pct}% 할인해 드려요` : '원하시면 더 이른 시간에 식사하실 수 있어요'),
    hourlyPrice: 30_000,
  },
};

export const verticalOf = (key: string): Vertical => VERTICALS[(key in VERTICALS ? key : 'practice') as VerticalKey];
