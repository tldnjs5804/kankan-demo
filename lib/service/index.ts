// 서비스 진입점. 앱(서버 컴포넌트·서버 액션)은 이 모듈만 import한다.
import { getDb, type Db } from '../db';
import { ensureSeeded } from './seed';

/** 공용 DB(첫 호출 시 비어 있으면 시드) */
export function db(): Db {
  const d = getDb();
  ensureSeeded(d);
  return d;
}

export * from './actions';
export * from './queries';
export * from './runner';
export * from './clock';
export * from './errors';
export { seed, SEED_PHONES } from './seed';
export { getStores, getStoreBySlug, getCustomerByPhone, getStoreById, getResources, type Store, type Resource } from './repo';
