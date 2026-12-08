// 칸칸 공실 처리 엔진의 데이터 타입. DB·UI와 무관한 순수 데이터만 정의한다.
// 모든 시각은 epoch milliseconds(UTC)이며, 날짜 경계는 한국 시간(KST, UTC+9) 기준이다.

export type Ms = number;
export const MIN: Ms = 60_000;
export const HOUR: Ms = 60 * MIN;

export const VACANCY_REASONS = [
  'CUSTOMER_CANCEL',
  'NO_SHOW',
  'NO_RECONFIRM',
  'PULLED_FORWARD',
  'RANK_MOVED',
] as const;
export type VacancyReason = (typeof VACANCY_REASONS)[number];

/** 당김(3단계)을 실행할 수 있는 공실 사유. 나머지 사유는 연쇄 당김 방지를 위해 건너뛴다. */
export const PULLABLE_REASONS: readonly VacancyReason[] = ['CUSTOMER_CANCEL', 'NO_SHOW', 'NO_RECONFIRM'];

export type VacancyStage = 'RANK1' | 'RANK2' | 'PULL' | 'TIMEDEAL';
export type VacancyStatus = 'OPEN' | 'FILLED' | 'EXPIRED' | 'CLOSED';

export interface Vacancy {
  id: number;
  storeId: number;
  resourceId: number;
  startAt: Ms;
  endAt: Ms;
  reason: VacancyReason;
  stage: VacancyStage;
  /** 이 공실(또는 부모 공실)에서 당김이 이미 성사됨 → 다시 당기지 않는다 */
  pullUsed: boolean;
  status: VacancyStatus;
  createdAt: Ms;
}

export type WaitStatus = 'ACTIVE' | 'FULFILLED' | 'VOIDED';

export interface WaitEntry {
  id: number;
  storeId: number;
  customerId: number;
  /** 한 번의 대기 등록(1·2순위 묶음) */
  groupId: number;
  rank: 1 | 2;
  resourceId: number;
  startAt: Ms;
  endAt: Ms;
  /** 기존 예약을 옮기려는 "변경 대기"면 그 예약 id, 신규 대기면 null */
  sourceReservationId: number | null;
  status: WaitStatus;
  createdAt: Ms;
}

export type ReservationStatus =
  | 'CONFIRMED'
  | 'CHECKED_IN'
  | 'NO_SHOW'
  | 'CANCELLED'
  | 'MOVED'
  | 'NOSHOW_REVOKED';

export type ReservationSource = 'DIRECT' | 'WAITLIST' | 'PULL' | 'TIMEDEAL' | 'SEED';

export interface Reservation {
  id: number;
  storeId: number;
  customerId: number;
  resourceId: number;
  startAt: Ms;
  endAt: Ms;
  status: ReservationStatus;
  source: ReservationSource;
  /** 재확인 문자 발송 횟수(0~2) */
  reconfirmSent: number;
  /** 재확인 응답 완료 또는 재확인 대상 아님 */
  reconfirmed: boolean;
  createdAt: Ms;
}

export type OfferKind = 'WAITLIST' | 'PULL';
export type OfferStatus = 'PENDING' | 'ACCEPTED' | 'EXPIRED' | 'DECLINED' | 'VOID';

export interface Offer {
  id: number;
  vacancyId: number;
  kind: OfferKind;
  waitlistId: number | null;
  reservationId: number | null;
  customerId: number;
  expiresAt: Ms;
  discountPct: number;
  status: OfferStatus;
  createdAt: Ms;
}

export interface Settings {
  /** 예약 시작 후 몇 분까지 체크인이 없으면 노쇼 */
  noShowMinutes: number;
  /** 체크인 허용 범위: 시작 ±N분 */
  checkinWindowMinutes: number;
  reconfirmEnabled: boolean;
  /** 전날 몇 시(KST)에 1차 재확인 문자 */
  reconfirmDayBeforeHour: number;
  /** 시작 몇 시간 전에 2차 재확인 문자 */
  reconfirmHoursBefore: number;
  /** 시작 몇 분 전까지 무응답이면 자동 취소 */
  reconfirmDeadlineMinutes: number;
  pullEnabled: boolean;
  /** 비게 될 뒷 슬롯이 지금부터 N시간 이상 뒤일 때만 당김 */
  pullMinHours: number;
  pullDiscountPct: number;
  /** 대기·당김 제안 응답 제한 시간(분) */
  offerMinutes: number;
  /** 노쇼 누적 N회 이상이면 예약 제한 */
  noShowLimit: number;
  maxActiveReservations: number;
  maxActiveWaitlists: number;
}

export const DEFAULT_SETTINGS: Settings = {
  noShowMinutes: 15,
  checkinWindowMinutes: 15,
  reconfirmEnabled: true,
  reconfirmDayBeforeHour: 20,
  reconfirmHoursBefore: 2,
  reconfirmDeadlineMinutes: 90,
  pullEnabled: true,
  pullMinHours: 3,
  pullDiscountPct: 5,
  offerMinutes: 15,
  noShowLimit: 3,
  maxActiveReservations: 3,
  maxActiveWaitlists: 3,
};

/** 당김 후보: 공실 시작까지 최소 리드타임 */
export const PULL_MIN_LEAD: Ms = 60 * MIN;
/** 공실 시작까지 이보다 적게 남으면 제안 없이 바로 타임딜 */
export const OFFER_CUTOFF: Ms = 10 * MIN;
/** 응답 제한 시간 하한 */
export const OFFER_MIN_WINDOW: Ms = 3 * MIN;
/** QR 토큰 갱신 주기 */
export const QR_PERIOD: Ms = 30_000;

export type Decision =
  | { type: 'NONE' }
  | { type: 'WAIT' }
  | { type: 'EXPIRE' }
  | { type: 'TIMEDEAL' }
  | {
      type: 'OFFER';
      stage: Exclude<VacancyStage, 'TIMEDEAL'>;
      kind: OfferKind;
      waitlistId: number | null;
      reservationId: number | null;
      customerId: number;
      expiresAt: Ms;
      discountPct: number;
    };

export interface DecideInput {
  vacancy: Vacancy;
  /** 같은 매장의 공실 전체(다른 공실과의 1·2순위 충돌 판단용) */
  vacancies: Vacancy[];
  waitlists: WaitEntry[];
  reservations: Reservation[];
  offers: Offer[];
  now: Ms;
  settings: Settings;
}

export type Check<R extends string> = { ok: true } | { ok: false; reason: R };
