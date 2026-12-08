// npm run seed: 로컬 DB를 시드 상태로 초기화한다
import { getDb } from '../lib/db';
import { seed } from '../lib/service/seed';
import { fmtClock } from '../lib/format';

const t0 = seed(getDb());
console.log(`시드 완료. 데모 시계: ${fmtClock(t0)} (정지)`);
