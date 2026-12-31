// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-03 10:32 PM Johnny Chu - Chu Hoàng Anh] DX-P1B — DX-AT-08 (proposed id): missing / wrong DB, env or version ⇒ doctor names the cause + the fix, exit code is right,
//   --json is ONE parseable JSON object on stdout. Each common newcomer failure is reproduced for real (no mocks): no DATABASE_URL, production-looking name, nothing
//   listening, wrong password, database missing, a working database.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { core } from '../core.mjs'; // TPL-5: the core is located by core.mjs
const { base, csdlTrong, skip } = await import(core('platform/test/_csdl.mjs'));
// [2026-12-31 10:02 PM Johnny Chu - Chu Hoàng Anh] OB-L1 DX-AT-08 — giới hạn chờ theo phiên bản lõi (đọc từ package.json của lõi)
import { coreAtLeast } from './_core-version.mjs';
export const doctorTimeoutMs = coreAtLeast(0, 9, 18) ? 60000 : 180000;

const RUN = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'run.mjs');
const doctor = (env) => {
  const e = { ...process.env, PA_NO_ENV_FILE: '1', ...env }; for (const [k, v] of Object.entries(env)) if (v === undefined) delete e[k];
  // [2026-12-31 03:31 PM Johnny Chu - Chu Hoàng Anh] OB-L1 L-328 — 60 s ⇒ 180 s: giới hạn này chặn treo, không đo tốc độ; doctor tra sổ lỗi bằng công cụ của lõi (tới 30 s / thao tác), trên máy bận một lần gọi vượt 60 s (stdout rỗng, đo 2026-12-31 trên v0.9.17)
  // [2026-12-31 10:02 PM Johnny Chu - Chu Hoàng Anh] OB-L1 DX-AT-08 — 180 s chỉ cho lõi < 0.9.18 (bản phát hành cũ chậm khi tra sổ lỗi); lõi ≥ 0.9.18 giữ 60 s để treo thật vẫn bị bắt sớm
  const r = spawnSync(process.execPath, [RUN, 'doctor', '--json'], { env: e, encoding: 'utf8', timeout: doctorTimeoutMs });
  let json; try { json = JSON.parse(r.stdout); } catch { assert.fail(`stdout is not one JSON object:\n${r.stdout}\n${r.stderr}`); }
  return { code: r.status, json, check: (id) => json.checks.find((c) => c.id === id) };
};
const freePort = () => new Promise((ok) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); });

test('DX-AT-08 no DATABASE_URL / production-looking name / nothing listening: failure with the fix, exit 1', async () => {
  const none = doctor({ DATABASE_URL: undefined });
  assert.equal(none.code, 1); assert.equal(none.json.ok, false);
  assert.equal(none.check('env').status, 'fail'); assert.match(none.check('env').remedy, /\.env\.example/);
  assert.equal(none.check('db').status, 'skip');
  assert.equal(none.check('node').status, 'pass');
  const prod = doctor({ DATABASE_URL: 'postgres://u:p@127.0.0.1:5432/company' });
  assert.equal(prod.check('env').status, 'fail'); assert.match(prod.check('env').message, /does not look like a development database/);
  const port = await freePort();
  const down = doctor({ DATABASE_URL: `postgres://u:p@127.0.0.1:${port}/pa_dev` });
  assert.equal(down.code, 1); assert.equal(down.check('db').status, 'fail');
  assert.match(down.check('db').message, new RegExp(`not reachable at 127\\.0\\.0\\.1:${port} \\(ECONNREFUSED\\)`));
  assert.match(down.check('db').remedy, /docker run/);
  assert.deepEqual(['role', 'migrations'].map((id) => down.check(id).status), ['skip', 'skip']);
});

test('DX-AT-08 wrong password / missing database / working database (real PostgreSQL)', { skip }, async () => {
  const u = new URL(base);
  const wrong = new URL(base); wrong.password = 'definitely-wrong'; wrong.pathname = '/pa_doctor_dev';
  const pw = doctor({ DATABASE_URL: wrong.toString() });
  assert.equal(pw.check('db').status, 'fail'); assert.match(pw.check('db').message, /refused the login \(28P01/);
  const missing = new URL(base); missing.pathname = '/pa_doctor_missing_dev';
  const m = doctor({ DATABASE_URL: missing.toString() });
  assert.equal(m.check('db').status, 'warn', 'a missing database is fixable by dev --create-db'); assert.match(m.check('db').remedy, /--create-db/);
  const url = await csdlTrong('pa_doctor_dev');
  const ok = doctor({ DATABASE_URL: url, DB_SET_ROLE: 'pa_doctor_app_role_missing' });
  assert.equal(ok.check('db').status, 'pass'); assert.match(ok.check('db').message, new RegExp(`as ${u.username}`));
  assert.equal(ok.check('role').status, 'warn', 'app role not created yet ⇒ warn, created by dev');
  assert.equal(ok.check('migrations').status, 'warn'); assert.match(ok.check('migrations').message, /migration\(s\) not applied yet/);
  for (const c of ok.json.checks) assert.ok(['pass', 'warn', 'fail', 'skip'].includes(c.status) && c.title && c.message, c.id);
});

// [2026-12-31 10:02 PM Johnny Chu - Chu Hoàng Anh] OB-L1 DX-AT-08 — giới hạn chờ của doctor: 60 s trên lõi ≥ 0.9.18, 180 s chỉ cho lõi cũ hơn (chạy main trên tag cũ, stab-bc03)
test('DX-AT-08 giới hạn chờ doctor theo phiên bản lõi: ≥ 0.9.18 ⇒ 60 s, cũ hơn ⇒ 180 s', async () => {
  const { coreVersion } = await import('./_core-version.mjs');
  const [x, y, z] = coreVersion.split('-')[0].split('.').map(Number);
  const moi = x > 0 || y > 9 || (y === 9 && z >= 18 && !coreVersion.includes('-'));
  assert.equal(doctorTimeoutMs, moi ? 60000 : 180000, `core ${coreVersion}`);
});
