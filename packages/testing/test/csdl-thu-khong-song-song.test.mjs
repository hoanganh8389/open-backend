// [2026-12-27 12:43 PM Johnny Chu - Chu Hoàng Anh] L-254 — CSDL thử do freshDb và bộ chạy (createBatchDb) tạo đều tắt truy vấn song song: Postgres trong Docker có /dev/shm 64 MB,
//   truy vấn song song làm đầy nó ⇒ segfault ⇒ máy chủ khởi động lại giữa lượt test (open-silk 0.9.16, 2026-12-27).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';

const T = await import('../dist/index.js');
const { createBatchDb, dropOwned } = await import('../dist/runner/isolate.js');
const admin = process.env.TEST_DATABASE_URL;
const skip = T.testDbSkip();

async function setting(url, db) {
  const c = new pg.Client({ connectionString: url }); await c.connect();
  try {
    const r = await c.query("SELECT s.setconfig FROM pg_db_role_setting s JOIN pg_database d ON d.oid = s.setdatabase WHERE d.datname = $1 AND s.setrole = 0", [db]);
    return (r.rows[0]?.setconfig ?? []).join(',');
  } finally { await c.end(); }
}
after(async () => { const { closeDb } = await import('@bizcity/platform/db/client'); await closeDb().catch(() => {}); });

test('freshDb: CSDL thử mang max_parallel_workers_per_gather = 0', { skip }, async () => {
  await T.freshDb('oc_t_khong_song_song');
  const db = new URL(process.env.DATABASE_URL).pathname.slice(1);
  assert.match(await setting(admin, db), /max_parallel_workers_per_gather=0/);
});

test('bộ chạy: CSDL của một mẻ (createBatchDb) mang max_parallel_workers_per_gather = 0', { skip }, async () => {
  const token = 'l254' + Date.now().toString(36);
  const name = 'oc_t_' + token + '_b1';
  try {
    await createBatchDb(admin, name, token);
    assert.match(await setting(admin, name), /max_parallel_workers_per_gather=0/);
  } finally { await dropOwned(admin, token); }
});
