// TDD RED 단계용 스텁: 시그니처만 정의하고 구현은 비워 둔다.
import type {
  Check, DecideInput, Decision, Ms, Offer, Reservation, ReservationSource, Settings, Vacancy, VacancyReason,
  VacancyStage, WaitEntry,
} from './types';

const todo = (): never => {
  throw new Error('not implemented');
};

export interface VacancySeed {
  resourceId: number;
  startAt: Ms;
  endAt: Ms;
  reason: VacancyReason;
  stage: VacancyStage;
  pullUsed: boolean;
}
export interface Fill { vacancyId: number; startAt: Ms; endAt: Ms; children: VacancySeed[] }
export type AcceptPlan =
  | { ok: false; reason: 'NOT_PENDING' | 'EXPIRED' | 'VACANCY_GONE' | 'TARGET_GONE' }
  | {
      ok: true;
      create: { customerId: number; resourceId: number; startAt: Ms; endAt: Ms; source: ReservationSource } | null;
      move: { reservationId: number; startAt: Ms; endAt: Ms; discountPct: number } | null;
      releaseReservationId: number | null;
      fulfillWaitlistId: number | null;
      voidWaitlistIds: number[];
      voidOfferIds: number[];
      newVacancies: VacancySeed[];
      fill: Fill;
    };
export interface AcceptInput {
  offer: Offer; vacancy: Vacancy; waitlists: WaitEntry[]; reservations: Reservation[]; offers: Offer[]; now: Ms; settings: Settings;
}

export const offerWindowMs = (_now: Ms, _start: Ms, _s: Settings): Ms | null => todo();
export const isPullCandidate = (_v: Vacancy, _r: Reservation, _now: Ms, _s: Settings): boolean => todo();
export const decideVacancy = (_i: DecideInput): Decision => todo();
export const planAccept = (_i: AcceptInput): AcceptPlan => todo();
export const planBooking = (
  _req: { resourceId: number; startAt: Ms; endAt: Ms },
  _vacancies: Vacancy[],
): { ok: true; fills: Fill[] } | { ok: false; reason: 'IN_PROCESS' } => todo();
export const canReserve = (
  _c: { noShowCount: number; activeReservations: number },
  _s: Settings,
): Check<'NO_SHOW_LIMIT' | 'TOO_MANY_RESERVATIONS'> => todo();
export const canWaitlist = (
  _c: { noShowCount: number; activeWaitGroups: number },
  _s: Settings,
): Check<'NO_SHOW_LIMIT' | 'TOO_MANY_WAITLISTS'> => todo();
export const reconfirmAction = (_r: Reservation, _now: Ms, _s: Settings): 'SEND1' | 'SEND2' | 'CANCEL' | 'SKIP' | null => todo();
export const noShowDue = (_r: Reservation, _now: Ms, _s: Settings): boolean => todo();
export const checkinCheck = (_r: Reservation, _now: Ms, _s: Settings): Check<'TOO_EARLY' | 'TOO_LATE' | 'NOT_ACTIVE'> => todo();
export const makeQrToken = (_storeId: number, _now: Ms, _secret: string): string => todo();
export const verifyQrToken = (
  _t: string, _now: Ms, _secret: string,
): { ok: true; storeId: number } | { ok: false; reason: 'EXPIRED' | 'INVALID' } => todo();
export const nextEventAt = (_i: {
  now: Ms; offers: Offer[]; vacancies: Vacancy[]; reservations: Reservation[]; settings: Settings;
}): Ms | null => todo();
