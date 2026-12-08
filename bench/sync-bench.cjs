// 동기 드라이버 비교: 제안 수락 = 조건부 UPDATE + UNIQUE INSERT 트랜잭션
const path = require('path'), fs = require('fs');
const kind = process.argv[2];
const dbFile = path.join(process.argv[3], `${kind}.db`);
for (const f of [dbFile, dbFile+'-wal', dbFile+'-shm']) fs.rmSync(f, {force:true});
function open() {
  if (kind === 'bsq') { const D = require(path.join(process.argv[3],'bsq/node_modules/better-sqlite3')); const d = new D(dbFile); d.pragma('journal_mode = WAL'); d.pragma('busy_timeout = 5000');
    return { exec: s=>d.exec(s), run:(s,...a)=>d.prepare(s).run(...a).changes, tx: fn=>d.transaction(fn).immediate() }; }
  const { DatabaseSync } = require('node:sqlite'); const d = new DatabaseSync(dbFile); d.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000');
  return { exec: s=>d.exec(s), run:(s,...a)=>Number(d.prepare(s).run(...a).changes), tx: fn=>{ d.exec('BEGIN IMMEDIATE'); try { const r=fn(); d.exec('COMMIT'); return r; } catch(e){ d.exec('ROLLBACK'); throw e; } } };
}
const a = open();
a.exec(`CREATE TABLE offer(id INTEGER PRIMARY KEY, status TEXT); CREATE TABLE slot_hold(room INTEGER, slot INTEGER, rid INTEGER, PRIMARY KEY(room,slot));`);
const N = 5000;
a.tx(()=>{ for (let i=0;i<N;i++) a.run('INSERT INTO offer(id,status) VALUES(?,?)', i, 'PENDING'); });
const accept = (c, offerId, room, slot) => { try { return c.tx(()=>{ if (c.run("UPDATE offer SET status='ACCEPTED' WHERE id=? AND status='PENDING'", offerId) !== 1) throw new Error('taken'); c.run('INSERT INTO slot_hold VALUES(?,?,?)', room, slot, offerId); return true; }); } catch { return false; } };
let t = process.hrtime.bigint();
for (let i=0;i<N;i++) accept(a, i, i%3, i);
const ms = Number(process.hrtime.bigint()-t)/1e6;
// 경합: 두 커넥션이 같은 슬롯을 두 제안으로 동시에 확보 시도, 같은 제안 재수락
const b = open();
a.exec("INSERT INTO offer VALUES(90001,'PENDING'),(90002,'PENDING')");
const r1 = accept(a, 90001, 9, 1), r2 = accept(b, 90002, 9, 1), r3 = accept(b, 90001, 9, 2);
console.log(JSON.stringify({kind, txPerSec: Math.round(N/(ms/1000)), msTotal: Math.round(ms), raceSameSlot: [r1,r2], reacceptSameOffer: r3}));
