// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-29 04:15 AM Johnny Chu - Chu Hoàng Anh] OB-L4 OB15-R2 — ONE run of the owner-approved PS-01 latency load (Q-STAB-2 A) in its own process, on this machine:
//   the same steps as the positive case of packages/platform/test/stab-ps01-latency-slo.test.mjs (golden module, seed_rows through the core import path,
//   rounds × concurrency of approved_budget), reusing _stab-load.mjs (no second load engine). Prints JSON { n, errors, p50, p95, p99 } (ms, nearest rank).
//   The positive case itself counts only on linux-ref; this run records what THIS machine measures, labelled with its profile by the caller.
import { readFileSync } from 'node:fs';

const { csdlMoi } = await import('../../../platform/test/_csdl.mjs');
const L = await import('../../../platform/test/_stab-load.mjs');
const B = L.nganSach('PS-01');
const seed = Number(process.argv[2] ?? 20261218);
const url = await csdlMoi(`oc_t_ob15_lat_${seed % 1000}`);
const pg = (await import('node:module')).createRequire(new URL('../../../platform/package.json', import.meta.url))('pg');
const golden = (f) => readFileSync(new URL(`../../../platform/test/golden/${f}`, import.meta.url), 'utf8');
const c = new pg.Client({ connectionString: url }); await c.connect();
try { await c.query(golden('0001_golden.sql') + golden('test-grant.sql')); } finally { await c.end(); }
let out;
try {
  const tenant = await L.donViTai(url, `ob15l${seed % 1000}`, B.seed_rows, { quaNhap: true });
  const r = L.chayTai({ warmup: 100, heapPoints: 1, getEvery: 1, listEvery: 1, mutant: null, tenant, rounds: B.rounds, concurrency: B.concurrency, seed });
  out = { ok: true, data: { n: r.n, errors: r.errors, p50: L.phanVi(r.ms, 50), p95: L.phanVi(r.ms, 95), p99: L.phanVi(r.ms, 99), rounds: B.rounds, concurrency: B.concurrency, seedRows: B.seed_rows } };
} catch (e) { out = { ok: false, error: String(e.message).slice(0, 600) }; }
process.stdout.write(`${JSON.stringify(out)}\n`);
process.exitCode = out.ok ? 0 : 1;
await (await import('../../../platform/dist/db/client.js')).db.destroy().catch(() => {});
setTimeout(() => process.exit(process.exitCode), 5000).unref();
