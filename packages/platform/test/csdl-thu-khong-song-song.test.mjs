// [2026-12-27 12:43 PM Johnny Chu - Chu Hoàng Anh] L-254 — CSDL thử do csdlMoi / csdlTrong của test lõi tạo đều tắt truy vấn song song (xem packages/testing/test/csdl-thu-khong-song-song.test.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { csdlTrong, skip } from './_csdl.mjs';

test('csdlTrong (dùng taoCsdl như csdlMoi): CSDL mang max_parallel_workers_per_gather = 0', { skip }, async () => {
  const url = await csdlTrong('oc_t_khong_song_song_p');
  const db = new URL(url).pathname.slice(1);
  const c = new pg.Client({ connectionString: url }); await c.connect();
  try { assert.equal((await c.query('SHOW max_parallel_workers_per_gather')).rows[0].max_parallel_workers_per_gather, '0', db); }
  finally { await c.end(); }
});
