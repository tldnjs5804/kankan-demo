// 칸칸 요금제(제안서 "경제적 플랜"): 월 구독 + 태블릿 렌탈. 화면(정산·요금제 패널)과 손익분기 계산이 이 표 하나를 본다.

export type PlanKey = 'basic' | 'standard' | 'premium' | 'custom';

export interface Plan {
  key: PlanKey;
  name: string;
  /** 월 요금(원). Custom은 별도 견적이라 null */
  monthly: number | null;
  tablets: number;
  software: string;
  pitch: string;
}

export const PLANS: Plan[] = [
  { key: 'basic', name: 'Basic', monthly: 59_000, tablets: 0, software: '포함', pitch: '태블릿 없이 소프트웨어만. 초기 진입 장벽 최소화' },
  { key: 'standard', name: 'Standard', monthly: 89_000, tablets: 1, software: '포함', pitch: '태블릿 1대 렌탈. 소형 매장·1인 사업자 추천' },
  { key: 'premium', name: 'Premium', monthly: 109_000, tablets: 2, software: '포함 · 고급 ver', pitch: '태블릿 2대 렌탈. 스크린골프는 프런트 1대 + 운영·체크인 1대' },
  { key: 'custom', name: 'Custom', monthly: null, tablets: 0, software: '맞춤 개발', pitch: '매장 전용 기능·업무 자동화·외부 시스템 연동. 요구사항별 견적' },
];

export interface Addon {
  key: 'tablet' | 'branch' | 'sms' | 'stats';
  name: string;
  price: string;
  note: string;
}

export const ADDONS: Addon[] = [
  { key: 'tablet', name: '추가 태블릿', price: '월 15,000~20,000원/대', note: '직원·공간별 예약 확인' },
  { key: 'branch', name: '추가 지점', price: '월 29,000~49,000원/지점', note: '다지점 통합 관리' },
  { key: 'sms', name: '문자 초과분', price: '10건당 1,900원 등', note: '실비 또는 정액 구간제' },
  { key: 'stats', name: '프리미엄 통계', price: '월 19,000원', note: '노쇼율·매출 회수 분석' },
];

/**
 * 비교 기준 월 99,000원. 제안서의 "시장 평균"이 아니라 대형 예약 플랫폼 매장용 상위 요금제 수준의 값이라
 * 화면에는 "비교 기준"으로만 쓴다(평균 근거가 생기면 label만 바꾼다).
 */
export const MARKET_REF = { monthly: 99_000, label: '대형 예약 플랫폼 상위 요금제 수준(월 99,000원)' } as const;

const round1 = (n: number) => Math.round(n * 10) / 10;

/** 월 요금을 메우는 데 필요한 회수 예약 건수(소수 첫째 자리). 회수 1건 매출이 0이면 Infinity */
export const breakEven = (monthly: number, perRecovery: number): number => (perRecovery > 0 ? round1(monthly / perRecovery) : Infinity);

/** 비교 기준 대비 절감률(%). 음수면 더 비싸다 */
export const savingsVsMarket = (monthly: number): number => round1(((MARKET_REF.monthly - monthly) / MARKET_REF.monthly) * 100);

/** 제안서 손익분기 예시의 회수 1건 매출(노쇼 1회 손실과 같은 값으로 가정) */
export const PROPOSAL_PER_RECOVERY = 50_000;
