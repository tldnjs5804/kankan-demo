// SQLite 스키마. 시각은 모두 epoch ms 정수.
export const SCHEMA = `
CREATE TABLE IF NOT EXISTS store (
  id INTEGER PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  vertical TEXT NOT NULL,            -- practice | salon | restaurant
  open_hour INTEGER NOT NULL,
  close_hour INTEGER NOT NULL,
  settings TEXT NOT NULL             -- JSON (lib/engine Settings)
);

CREATE TABLE IF NOT EXISTS resource (
  id INTEGER PRIMARY KEY,
  store_id INTEGER NOT NULL REFERENCES store(id),
  name TEXT NOT NULL,
  capacity INTEGER,                  -- 식당 테이블 수용 인원
  sort INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS customer (
  id INTEGER PRIMARY KEY,
  phone TEXT NOT NULL UNIQUE,        -- 숫자만, 고객 식별 키
  name TEXT NOT NULL,
  no_show_count INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS reservation (
  id INTEGER PRIMARY KEY,
  store_id INTEGER NOT NULL REFERENCES store(id),
  customer_id INTEGER NOT NULL REFERENCES customer(id),
  resource_id INTEGER NOT NULL REFERENCES resource(id),
  start_at INTEGER NOT NULL,
  end_at INTEGER NOT NULL,
  status TEXT NOT NULL,              -- CONFIRMED | CHECKED_IN | NO_SHOW | CANCELLED | MOVED | NOSHOW_REVOKED
  source TEXT NOT NULL,              -- DIRECT | WAITLIST | PULL | TIMEDEAL | SEED
  cancel_reason TEXT,
  menu TEXT,                         -- 미용실 시술명
  party_size INTEGER,                -- 식당 인원
  discount_pct INTEGER NOT NULL DEFAULT 0,
  discount_applied INTEGER NOT NULL DEFAULT 0,
  moved_from_start INTEGER,          -- 당김/변경 전 시작 시각
  reconfirm_sent INTEGER NOT NULL DEFAULT 0,
  reconfirmed INTEGER NOT NULL DEFAULT 0,
  reconfirm_token TEXT UNIQUE,
  checked_in_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_res_store_time ON reservation(store_id, start_at);
CREATE INDEX IF NOT EXISTS ix_res_customer ON reservation(customer_id, status);

-- 살아 있는 예약이 차지한 1시간 칸. PRIMARY KEY가 이중 예약을 DB 수준에서 막는다.
CREATE TABLE IF NOT EXISTS slot_hold (
  resource_id INTEGER NOT NULL,
  slot_start INTEGER NOT NULL,
  reservation_id INTEGER NOT NULL REFERENCES reservation(id),
  PRIMARY KEY (resource_id, slot_start)
);
CREATE INDEX IF NOT EXISTS ix_hold_res ON slot_hold(reservation_id);

CREATE TABLE IF NOT EXISTS waitlist (
  id INTEGER PRIMARY KEY,
  store_id INTEGER NOT NULL REFERENCES store(id),
  customer_id INTEGER NOT NULL REFERENCES customer(id),
  group_id INTEGER NOT NULL,
  rank INTEGER NOT NULL CHECK (rank IN (1, 2)),
  resource_id INTEGER NOT NULL REFERENCES resource(id),
  start_at INTEGER NOT NULL,
  end_at INTEGER NOT NULL,
  source_reservation_id INTEGER REFERENCES reservation(id),
  status TEXT NOT NULL,              -- ACTIVE | FULFILLED | VOIDED
  consent INTEGER NOT NULL,
  menu TEXT,
  party_size INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_wait_store ON waitlist(store_id, status);

CREATE TABLE IF NOT EXISTS vacancy (
  id INTEGER PRIMARY KEY,
  store_id INTEGER NOT NULL REFERENCES store(id),
  resource_id INTEGER NOT NULL REFERENCES resource(id),
  start_at INTEGER NOT NULL,
  end_at INTEGER NOT NULL,
  reason TEXT NOT NULL,
  stage TEXT NOT NULL,               -- RANK1 | RANK2 | PULL | TIMEDEAL
  pull_used INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL,              -- OPEN | FILLED | EXPIRED | CLOSED
  parent_id INTEGER REFERENCES vacancy(id),
  root_id INTEGER,                   -- 최초 공실 id (통계용)
  source_reservation_id INTEGER,
  filled_by TEXT,                    -- WAITLIST | PULL | DIRECT | TIMEDEAL
  filled_minutes INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  closed_at INTEGER
);
CREATE INDEX IF NOT EXISTS ix_vac_store ON vacancy(store_id, status);

CREATE TABLE IF NOT EXISTS offer (
  id INTEGER PRIMARY KEY,
  vacancy_id INTEGER NOT NULL REFERENCES vacancy(id),
  kind TEXT NOT NULL,                -- WAITLIST | PULL
  waitlist_id INTEGER REFERENCES waitlist(id),
  reservation_id INTEGER REFERENCES reservation(id),
  customer_id INTEGER NOT NULL REFERENCES customer(id),
  token TEXT NOT NULL UNIQUE,        -- 일회용 링크 토큰
  expires_at INTEGER NOT NULL,
  discount_pct INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL,              -- PENDING | ACCEPTED | EXPIRED | DECLINED | VOID
  created_at INTEGER NOT NULL,
  decided_at INTEGER
);
CREATE INDEX IF NOT EXISTS ix_offer_vac ON offer(vacancy_id);
-- 공실당 진행 중 제안은 최대 1개 (엔진 규칙을 DB에서도 보장)
CREATE UNIQUE INDEX IF NOT EXISTS ux_offer_pending ON offer(vacancy_id) WHERE status = 'PENDING';

CREATE TABLE IF NOT EXISTS message (
  id INTEGER PRIMARY KEY,
  store_id INTEGER,
  phone TEXT NOT NULL,
  kind TEXT NOT NULL,
  body TEXT NOT NULL,
  link TEXT,
  sent_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS event_log (
  id INTEGER PRIMARY KEY,
  store_id INTEGER,
  at INTEGER NOT NULL,
  kind TEXT NOT NULL,
  text TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`;
