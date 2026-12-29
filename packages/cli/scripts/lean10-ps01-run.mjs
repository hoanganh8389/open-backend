// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-29 03:07 PM Johnny Chu - Chu Hoàng Anh] OB-L2-LEAN10 — ONE run of the owner-approved PS-01 workload (Q-STAB-2 A, 2026-12-18) for LEAN-10, in its own process:
//   the same steps as packages/server/test/fixtures/ob15-latency.mjs (OB-L4, imported helpers read-only, not edited): golden module, seed_rows through the core
//   import path, rounds × concurrency of approved_budget, run by _stab-load (no second load engine). Adds what LEAN-10 needs: the load process's RSS before and
//   after the measured rounds, heap, and the database size after seed + load. Prints ONE JSON line { ok, data | error }. Needs TEST_DATABASE_URL (csdlMoi).
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const { csdlMoi } = await import('../../platform/test/_csdl.mjs');
const L = await import('../../platform/test/_stab-load.mjs');
const B = L.nganSach('PS-01');
const seed = Number(process.argv[2] ?? 20261229);
const url = await csdlMoi(`oc_t_lean10_ps01_${seed % 1000}`);
const pg = createRequire(new URL('../../platform/package.json', import.meta.url))('pg');
const golden = (f) => readFileSync(new URL(`../../platform/test/golden/${f}`, import.meta.url), 'utf8');
const q = async (sql, params) => { const c = new pg.Client({ connectionString: url }); await c.connect(); try { return await c.query(sql, params); } finally { await c.end(); } };
let out;
try {
  await q(golden('0001_golden.sql') + golden('test-grant.sql'));
  const tenant = await L.donViTai(url, `l10p${seed % 1000}`, B.seed_rows, { quaNhap: true });
  const r = L.chayTai({ warmup: 100, heapPoints: 1, getEvery: 1, listEvery: 1, mutant: null, tenant, rounds: B.rounds, concurrency: B.concurrency, seed });
  const dbBytes = Number((await q('SELECT pg_database_size(current_database()) AS b')).rows[0].b);
  const r1 = (x) => Math.round(x * 10) / 10;
  out = { ok: true, data: { n: r.n, errors: r.errors, p50Ms: r1(L.phanVi(r.ms, 50)), p95Ms: r1(L.phanVi(r.ms, 95)), p99Ms: r1(L.phanVi(r.ms, 99)), rssBeforeMb: r1(r.rss0), rssAfterMb: r1(r.rss1), heapBeforeMb: r1(r.heap0), heapAfterMb: r1(r.heap1), dbMb: r1(dbBytes / 1048576), rounds: B.rounds, concurrency: B.concurrency, seedRows: B.seed_rows } };
} catch (e) { out = { ok: false, error: String(e.message).slice(0, 600) }; }
process.stdout.write(`${JSON.stringify(out)}\n`);
process.exitCode = out.ok ? 0 : 1;
await (await import('../../platform/dist/db/client.js')).db.destroy().catch(() => {});
setTimeout(() => process.exit(process.exitCode), 5000).unref();
