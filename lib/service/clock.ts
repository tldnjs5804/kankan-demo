// 데모 시계. 엔진과 모든 화면은 시스템 시계 대신 이 시계를 쓴다.
// 정지 상태면 고정 시각, 재생 상태면 (실제 시각 + 오프셋).
import type { Db } from '../db';
import type { Ms } from '../engine';
import { getMeta, setMeta } from './repo';

export interface ClockState {
  now: Ms;
  frozen: boolean;
}

export function clockState(db: Db): ClockState {
  const frozen = getMeta(db, 'clock_frozen');
  if (frozen) return { now: Number(frozen), frozen: true };
  return { now: Date.now() + Number(getMeta(db, 'clock_offset') ?? 0), frozen: false };
}

export const clockNow = (db: Db): Ms => clockState(db).now;

export function setClock(db: Db, t: Ms) {
  if (getMeta(db, 'clock_frozen')) setMeta(db, 'clock_frozen', String(t));
  else setMeta(db, 'clock_offset', String(t - Date.now()));
}

export function setFrozen(db: Db, frozen: boolean) {
  const now = clockNow(db);
  if (frozen) setMeta(db, 'clock_frozen', String(now));
  else {
    setMeta(db, 'clock_frozen', '');
    setMeta(db, 'clock_offset', String(now - Date.now()));
  }
}
