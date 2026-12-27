// [2026-12-27 01:36 PM Johnny Chu - Chu Hoàng Anh] L-257 — `bizcity owner create`: tài khoản chủ đầu tiên lúc triển khai, tiến trình CLI thật trên Postgres thật (vai migration).
//   Dùng sai (thiếu cờ, thừa đối số) ⇒ thoát 2, không chạm CSDL; thiếu DATABASE_URL ⇒ UAR_CONFIG_MISSING; có trong trợ giúp;
//   migrate apply → thêm đơn vị → owner create in mật khẩu tạm một lần → đăng nhập được bằng mật khẩu đó (verifyPassword) → lần hai bị từ chối FIRST_OWNER_EXISTS.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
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
  assert.match(r.stdout, /owner create --tenant <code> --email <e> --name/);
});

test('dùng sai ⇒ thoát 2 trước khi chạm CSDL; thiếu DATABASE_URL ⇒ UAR_CONFIG_MISSING', () => {
  const miss = cli(['owner', 'create', '--tenant', 'x'], noDbEnv());
  assert.equal(miss.status, 2, miss.out + miss.err);
  assert.match(miss.res.error.message, /--email, --name/);
  const extra = cli(['owner', 'create', 'thua', '--tenant', 'x', '--email', 'a@b.vn', '--name', 'A'], noDbEnv());
  assert.equal(extra.status, 2);
  const nodb = cli(['owner', 'create', '--tenant', 'x', '--email', 'a@b.vn', '--name', 'A'], noDbEnv());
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
