// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-30 05:54 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB15-SEED — seed once, measure many times: a kept seed (--keep-src) reused with --src gives the same source checksum,
//   the same rows and seed version; a fresh seed of the same version gives the same checksum too; measuring against it keeps it and records it (data.seed, data.seedReused);
//   a changed seed, a wrong size, a missing or an existing database are refused. Small seed (calibrate 2 000 documents) so it runs in the suite.
//   Needs TEST_DATABASE_URL and TEST_PG_CONTAINER (pg_dump in the container).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const skip = !(process.env.TEST_DATABASE_URL && process.env.TEST_PG_CONTAINER) && 'needs TEST_DATABASE_URL and TEST_PG_CONTAINER';
const M = await import('./ob15-measure.mjs');
const pg = createRequire(new URL('../../platform/package.json', import.meta.url))('pg');
const NAME = `ob15_seed_t_${process.pid}`;
const base = process.env.TEST_DATABASE_URL;
const admin = async (sql, args) => { const c = new pg.Client({ connectionString: base }); await c.connect(); try { return await c.query(sql, args); } finally { await c.end(); } };
after(async () => { if (!skip) await admin(`DROP DATABASE IF EXISTS ${NAME} WITH (FORCE)`).catch(() => {}); });

test('a kept seed reused with --src: same checksum, rows and version; measuring keeps it and records it; changes and mismatches are refused', { skip, timeout: 900_000 }, async () => {
  M.setStepTimeout(600_000);
  await admin(`DROP DATABASE IF EXISTS ${NAME} WITH (FORCE)`);
  // the default path first (it sets up the core's configuration, as a measuring run does)
  const fresh = await M.prepareSource({ mb: 1, logical: 'oc_t_ob15_seed_fresh', calibrate: 2000 });
  await admin(`DROP DATABASE IF EXISTS ${fresh.name} WITH (FORCE)`);
  assert.equal(fresh.keep, false);
  const a = await M.prepareSource({ mb: 1, keepSrc: NAME, calibrate: 2000 });
  assert.deepEqual([a.reused, a.keep, a.name], [false, true, NAME]);
  assert.equal(a.identity.seedVersion, M.SEED_VERSION);
  assert.equal(a.identity.rows.business_documents, a.data.tables.business_documents);
  assert.equal(a.identity.rows.document_versions, a.data.tables.document_versions);
  assert.ok(a.identity.rows.business_documents >= 2000 && a.identity.dbBytes > 0);
  assert.match(a.identity.checksum, /^[0-9a-f]{32}$/);
  assert.equal(a.identity.checksum, fresh.identity.checksum, 'the seed is deterministic: a fresh seed of the same version has the same checksum');

  const b = await M.prepareSource({ mb: 1, src: NAME });
  assert.deepEqual([b.reused, b.keep], [true, true]);
  assert.equal(b.identity.checksum, a.identity.checksum, 'a reused seed has the same source checksum');
  assert.deepEqual(b.identity.rows, a.identity.rows);
  assert.deepEqual(b.data, a.data, 'the seed data travels with the kept database');

  const ev = await M.measureSize({ mb: 1, runs: 1, src: NAME }); // one run is enough here: the record and the kept seed are what this test checks
  assert.equal(ev.data.seedReused, true);
  assert.equal(ev.data.seed.checksum, a.identity.checksum);
  assert.equal(ev.data.seed.database, NAME);
  assert.equal(ev.runs.length, 1);
  for (const r of ev.runs) assert.deepEqual([r.ready, r.restorePoint.beforeKept, r.restorePoint.afterLost], [true, true, true], 'each run restores into its own fresh target');
  assert.equal((await admin('SELECT 1 FROM pg_database WHERE datname = $1', [NAME])).rows.length, 1, 'the reused seed is not dropped');
  assert.equal((await M.seedIdentity(Object.assign(new URL(base), { pathname: `/${NAME}` }).toString())).checksum, a.identity.checksum, 'the runs leave the seeded rows as they were');

  await assert.rejects(M.prepareSource({ mb: 1, keepSrc: NAME, calibrate: 2000 }), /already exists/);
  await assert.rejects(M.prepareSource({ mb: 2, src: NAME }), /seeded for 1 MB, not 2 MB/);
  await assert.rejects(M.prepareSource({ mb: 1, src: `${NAME}_none` }), /no such database/);
  await assert.rejects(M.prepareSource({ mb: 1, keepSrc: 'oc_t_x_keep' }), /not oc_t_/);
  const u = Object.assign(new URL(base), { pathname: `/${NAME}` }).toString();
  const c = new pg.Client({ connectionString: u }); await c.connect();
  try { await c.query("UPDATE business_documents SET title = title || ' x' WHERE doc_ref = 'ob15.sale:OB15-1'"); } finally { await c.end(); }
  await assert.rejects(M.prepareSource({ mb: 1, src: NAME }), /seeded rows changed/, 'one changed seeded row is caught by the checksum');
});
