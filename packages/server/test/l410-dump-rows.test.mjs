// [2027-01-01 06:40 PM Johnny Chu - Chu Hoàng Anh] OB-L2 L-410 — fixtures/docker-pg-tools.mjs dumpRows must count the rows of a dump whose
//   `pg_restore --data-only` output is larger than spawnSync's buffer (64 MB). It read the whole output into memory, so the 1 GB RTO drill
//   (ob15-measure.mjs, several GB of COPY text) stopped in the export with "pg_restore --data-only (mã null)" — status null = ENOBUFS.
//   The product reader (instance-transfer.ts) already streams; this proves the test tool does too. Real Postgres, pg tools in TEST_PG_CONTAINER.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { base, csdlTrong, skip as noDb, xoaCsdl } from '../../platform/test/_csdl.mjs';
import tools from './fixtures/docker-pg-tools.mjs';

const CT = process.env.TEST_PG_CONTAINER || 'oc-test-pg';
const coDocker = !noDb && spawnSync('docker', ['exec', CT, 'pg_dump', '--version'], { encoding: 'utf8' }).status === 0;
const skip = noDb || (!coDocker && `không có container ${CT} có pg_dump (đặt TEST_PG_CONTAINER)`);
const pg = createRequire(new URL('../../platform/package.json', import.meta.url))('pg');
const dir = mkdtempSync(path.join(tmpdir(), 'l410-'));
let db = null;

after(async () => {
  rmSync(dir, { recursive: true, force: true });
  if (db) { const admin = new pg.Client({ connectionString: base }); await admin.connect(); try { await xoaCsdl(admin, new URL(db).pathname.slice(1), true).catch(() => {}); } finally { await admin.end(); } }
});

// 1.2 million rows of about 70 bytes each ⇒ about 85 MB of COPY text, above the 64 MB buffer; the custom-format dump itself stays small.
const ROWS = 1_200_000;

test('L-410: dumpRows counts a dump whose data output is larger than 64 MB, and a small table next to it', { skip, timeout: 600_000 }, async () => {
  db = await csdlTrong('oc_t_l410');
  const c = new pg.Client({ connectionString: db }); await c.connect();
  try {
    await c.query('CREATE TABLE public.big (id bigint PRIMARY KEY, pad text NOT NULL)');
    await c.query(`INSERT INTO public.big SELECT g, repeat(md5(g::text), 2) FROM generate_series(1, ${ROWS}) g`);
    await c.query('CREATE TABLE public."small ""one""" (id int)');
    await c.query('INSERT INTO public."small ""one""" SELECT generate_series(1, 7)');
  } finally { await c.end(); }
  const file = path.join(dir, 'l410.dump');
  await tools.dump(db, file);
  assert.ok(statSync(file).size > 0);
  const rows = await tools.dumpRows(file);
  assert.equal(rows['public.big'], ROWS);
  assert.equal(rows['public.small "one"'], 7);
});
