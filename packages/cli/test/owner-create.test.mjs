// [2026-12-27 01:36 PM Johnny Chu - Chu Hoàng Anh] L-257 — `bizcity owner create`: tài khoản chủ đầu tiên lúc triển khai, tiến trình CLI thật trên Postgres thật (vai migration).
//   Dùng sai (thiếu cờ, thừa đối số) ⇒ thoát 2, không chạm CSDL; thiếu DATABASE_URL ⇒ UAR_CONFIG_MISSING; có trong trợ giúp;
//   migrate apply → thêm đơn vị → owner create in mật khẩu tạm một lần → đăng nhập được bằng mật khẩu đó (verifyPassword) → lần hai bị từ chối FIRST_OWNER_EXISTS.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { csdlTrong, skip } from '../../platform/test/_csdl.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const APP = path.join(HERE, 'fixtures', 'app');
const BIN = path.join(HERE, '..', 'bin', 'bizcity.mjs');

let url, env;
const q = async (sql, params = []) => { const c = new pg.Client({ connectionString: url }); await c.connect(); try { return (await c.query(sql, params)).rows; } finally { await c.end(); } };
function cli(args, e = env) {
  const r = spawnSync(process.execPath, [BIN, ...args, '--json'], { cwd: APP, env: e, encoding: 'utf8', timeout: 120_000 });
  let res = null;
  try { res = JSON.parse(r.stdout.trim().split('\n').pop()); } catch { res = null; }
  return { status: r.status, res, out: r.stdout, err: r.stderr };
}
const noDbEnv = () => { const e = { ...process.env }; for (const k of ['DATABASE_URL', 'TEST_DATABASE_URL']) delete e[k]; return e; };

test('trợ giúp có owner create', () => {
  const r = spawnSync(process.execPath, [BIN, 'help'], { cwd: APP, env: noDbEnv(), encoding: 'utf8' });
  assert.equal(r.status, 0);
  assert.match(r.stdout, /owner create \[--tenant <code>\] \[--email <e>\]/);
  assert.match(r.stdout, /BIZCITY_OWNER_PASSWORD/);
});

// [2026-12-27 03:58 PM Johnny Chu - Chu Hoàng Anh] L-257 — cờ nay tuỳ chọn: chỉ cờ RỖNG / thừa đối số là dùng sai (thoát 2, không chạm CSDL)
test('dùng sai ⇒ thoát 2 trước khi chạm CSDL; thiếu DATABASE_URL ⇒ UAR_CONFIG_MISSING', () => {
  const empty = cli(['owner', 'create', '--tenant=', '--email', 'a@b.vn'], noDbEnv());
  assert.equal(empty.status, 2, empty.out + empty.err);
  assert.match(empty.res.error.message, /--tenant needs a value/);
  const extra = cli(['owner', 'create', 'thua'], noDbEnv());
  assert.equal(extra.status, 2);
  const nodb = cli(['owner', 'create'], noDbEnv());
  assert.equal(nodb.res.error.code, 'UAR_CONFIG_MISSING');
});

before(async () => {
  if (skip) return;
  url = await csdlTrong('oc_t_owner_create');
  env = { ...process.env, DATABASE_URL: url, NODE_ENV: 'test', OTEL_SDK_DISABLED: 'true' };
  delete env.DB_SET_ROLE;
  const m = cli(['migrate', 'apply']);
  assert.equal(m.status, 0, m.out + m.err);
  await q("INSERT INTO tenants (code, name) VALUES ('cua-hang', 'Cửa hàng thử')");
});

test('owner create: in mật khẩu tạm một lần, đăng nhập được, bắt đổi; lần hai bị từ chối', { skip }, async () => {
  const r = cli(['owner', 'create', '--tenant', 'cua-hang', '--email', 'chu@cua-hang.vn', '--name', 'Chủ cửa hàng', '--by', 'test:owner-create']);
  assert.equal(r.status, 0, r.out + r.err);
  assert.equal(r.res.data.role, 'owner');
  const pw = r.res.data.temporaryPassword;
  const [u] = await q("SELECT password_hash, must_change_password, invited_by FROM users WHERE email = 'chu@cua-hang.vn'");
  assert.equal(u.must_change_password, true);
  assert.equal(u.invited_by, 'test:owner-create');
  const { verifyPassword } = await import('../../platform/dist/core/security/password.js');
  assert.equal(await verifyPassword(pw, u.password_hash), true);

  const text = spawnSync(process.execPath, [BIN, 'owner', 'create', '--tenant', 'cua-hang', '--email', 'chu2@cua-hang.vn', '--name', 'Chủ hai'], { cwd: APP, env, encoding: 'utf8' });
  assert.equal(text.status, 1);
  assert.match(text.stderr, /CONFLICT/);
  assert.equal((await q('SELECT count(*)::int AS n FROM users')).at(0).n, 1);
  const again = cli(['owner', 'create', '--tenant', 'cua-hang', '--email', 'chu3@cua-hang.vn', '--name', 'Chủ ba']);
  assert.equal(again.res.error.details.reason, 'FIRST_OWNER_EXISTS');
});

// [2026-12-27 03:58 PM Johnny Chu - Chu Hoàng Anh] L-257 — dev dựng nhanh, CLI thật: --if-missing chạy lại không lỗi; nhiều đơn vị ⇒ phải chọn;
//   BIZCITY_OWNER_PASSWORD đặt mật khẩu biết trước (không bắt đổi) + --out ghi tệp đăng nhập; không --email ⇒ owner@<mã>.local.
test('dev: --if-missing bỏ qua; mật khẩu từ biến môi trường + --out; email mặc định', { skip }, async () => {
  const skipRun = cli(['owner', 'create', '--if-missing']);
  assert.equal(skipRun.status, 0, skipRun.out + skipRun.err);
  assert.equal(skipRun.res.data.skipped, true);

  await q("INSERT INTO tenants (code, name) VALUES ('cua-hang-2', 'Cửa hàng hai')");
  const pick = cli(['owner', 'create']);
  assert.equal(pick.res.error.details.field, 'tenantCode');

  const out = path.join(os.tmpdir(), `bizcity-owner-${process.pid}.txt`);
  try {
    const r = cli(['owner', 'create', '--tenant', 'cua-hang-2', '--out', out], { ...env, BIZCITY_OWNER_PASSWORD: 'Dev-cua-hang-hai-7' });
    assert.equal(r.status, 0, r.out + r.err);
    assert.equal(r.res.data.email, 'owner@cua-hang-2.local');
    assert.equal(r.res.data.mustChangePassword, false);
    const saved = readFileSync(out, 'utf8');
    assert.match(saved, /^email=owner@cua-hang-2\.local$/m);
    assert.match(saved, /^password=Dev-cua-hang-hai-7$/m);
    const [u] = await q("SELECT password_hash, must_change_password FROM users WHERE email = 'owner@cua-hang-2.local'");
    assert.equal(u.must_change_password, false);
    const { verifyPassword } = await import('../../platform/dist/core/security/password.js');
    assert.equal(await verifyPassword('Dev-cua-hang-hai-7', u.password_hash), true);
  } finally { rmSync(out, { force: true }); }
});
