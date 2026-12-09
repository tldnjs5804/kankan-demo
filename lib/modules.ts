// 업종별 운영 모듈: 공통 예약 엔진(대기·연쇄 이동·당김·타임딜·재확인·QR·노쇼) 위에 업종마다 다른 "자원"과 "소요 시간"만 얹는다.
// 연습실·미용실·식당은 이 데모에 구현돼 있고(lib/verticals.ts), 스크린골프·에스테틱은 Custom 플랜으로 붙일 설계안이다.
import { VERTICALS, type VerticalKey } from './verticals';

export interface IndustryModule {
  key: string;
  label: string;
  /** 데모에서 실제로 돌아가는 업종이면 그 업종 키 */
  vertical: VerticalKey | null;
  /** 예약 대상 자원 */
  resources: string[];
  /** 이용 시간이 정해지는 방식 */
  duration: string;
  /** 공통 엔진 기본값과 달라지는 운영 규칙 */
  rules: string[];
  /** 추천 구성 */
  plan: string;
}

const v = VERTICALS;

export const MODULES: IndustryModule[] = [
  {
    key: 'practice',
    label: v.practice.label,
    vertical: 'practice',
    resources: ['룸(A·B·C룸)'],
    duration: `${v.practice.durations.join('·')}시간 단위`,
    rules: ['노쇼 판정 15분', '당김 할인 기본 5%', '재확인: 전날 20시 + 2시간 전'],
    plan: 'Basic~Standard',
  },
  {
    key: 'salon',
    label: '미용실 · 네일',
    vertical: 'salon',
    resources: ['디자이너별 일정', '시술실 · 좌석'],
    duration: `시술 메뉴가 소요 시간을 정함(${v.salon.menus!.map((m) => `${m.name} ${m.hours}h`).join(' · ')})`,
    rules: [`노쇼 판정 ${v.salon.settings.noShowMinutes}분(준비 시간이 길어 빨리 판정)`, `재확인 전날 ${v.salon.settings.reconfirmDayBeforeHour}시`, '당김 혜택: 시술 금액 할인'],
    plan: 'Standard',
  },
  {
    key: 'restaurant',
    label: v.restaurant.label,
    vertical: 'restaurant',
    resources: ['테이블(수용 인원)'],
    duration: '식사 1~2시간 · 인원수로 테이블 배정',
    rules: [`노쇼 판정 ${v.restaurant.settings.noShowMinutes}분`, '당김은 할인 없이(0%)', `재확인 ${v.restaurant.settings.reconfirmHoursBefore}시간 전 · 마감 ${v.restaurant.settings.reconfirmDeadlineMinutes! / 60}시간 전`],
    plan: 'Standard',
  },
  {
    key: 'golf',
    label: '스크린골프',
    vertical: null,
    resources: ['룸별 예약', '타석 · 장비 배정'],
    duration: '이용 시간(1~2시간) · 인원별 게임 시간',
    rules: ['프런트 태블릿 1대 + 운영·체크인 태블릿 1대', '빈 룸은 당김 → 타임딜(평일 낮 할인)', '단체 예약은 대표자 재확인'],
    plan: 'Premium',
  },
  {
    key: 'esthetic',
    label: '에스테틱 · 마사지',
    vertical: null,
    resources: ['관리사별 일정', '관리실 배정'],
    duration: '프로그램별 소요 시간(60·90·120분)',
    rules: ['관리사 지정 예약은 같은 관리사 대기자에게만 제안', '프로그램 길이에 맞는 빈칸만 타임딜', '정기 회원은 재확인 1회로 축소'],
    plan: 'Custom',
  },
];

/** 공통 예약 엔진이 업종과 상관없이 제공하는 기능 */
export const CORE_ENGINE = ['문자 링크 예약', '1·2순위 대기', '연쇄 이동', '당김 할인', '타임딜', '재확인 문자', 'QR 체크인', '노쇼 자동 판정', '고객 이력'];
