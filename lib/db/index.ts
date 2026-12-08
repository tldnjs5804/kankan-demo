import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import { SCHEMA } from './schema';

export type Db = Database.Database;

/** 파일(또는 ':memory:') DB를 열고 스키마를 보장한다. */
export function openDb(file: string): Db {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new Database(file);
  db.pragma('journal_mode = WAL');
  db.pragma('busy_timeout = 5000');
  db.pragma('foreign_keys = ON');
  db.exec(SCHEMA);
  return db;
}

const DB_FILE = process.env.KANKAN_DB ?? path.join(process.cwd(), 'data', 'kankan.db');

// Next dev(HMR)에서 모듈이 다시 로드돼도 커넥션을 하나로 유지한다
const g = globalThis as unknown as { __kankanDb?: Db };

export function getDb(): Db {
  if (!g.__kankanDb) g.__kankanDb = openDb(DB_FILE);
  return g.__kankanDb;
}
