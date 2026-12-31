// [2026-12-30 08:24 PM Johnny Chu - Chu Hoàng Anh] OB-L2-RTLOGIN — owner 2026-12-30 (option 3): separate migrate and runtime logins, on a real PostgreSQL.
//   The migrate login is a non-superuser owner with CREATEROLE (what `bizcity init` users have). `migrate()` with APP_RUNTIME_PASSWORD gives the
//   runtime role LOGIN; the server then logs in as that role directly:
//   - readiness: every check passes, role = pass (state READY, not DEGRADED); DDL refused; RESET ROLE stays the runtime role;
//   - the password never appears in any output, any SQL text sent by the core, or the stored rolpassword (a SCRAM verifier only);
//   - changing the password and migrating again rotates it (old login refused);
//   - an older app (no APP_RUNTIME_PASSWORD, DB_SET_ROLE from the owner login) keeps a NOLOGIN role and still starts, with role = warn.
//   Roles belong to the whole PostgreSQL server ⇒ names carry the worktree suffix; after() drops them.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { base, csdlTrong, skip, HAU_TO } from '../../platform/test/_csdl.mjs';

const pg = createRequire(new URL('../../platform/package.json', import.meta.url))('pg');
const MIGRATE = fileURLToPath(new URL('./fixtures/cll0001-migrate.mjs', import.meta.url));
const ROLE_FIX = fileURLToPath(new URL('./fixtures/at17-role.mjs', import.meta.url));
const sfx = HAU_TO || 'x';
const OWN = `rtl_${sfx}_own`, RT = `rtl_${sfx}_rt`, OLD = `rtl_${sfx}_old`;
const OWN_PW = randomBytes(16).toString('hex');
const PW = randomBytes(24).toString('hex'), PW2 = randomBytes(24).toString('hex');
let adminUrl, ownUrl, dbName;
const as = (user, pass) => { const u = new URL(adminUrl); u.username = user; u.password = pass; return u.toString(); };
const children = new Set();

async function q(url, text, values = []) {
  const c = new pg.Client({ connectionString: url }); await c.connect();
  try { return (await c.query(text, values)).rows; } finally { await c.end(); }
}
const dropRoles = async () => {
  // [2026-12-31 04:40 PM Johnny Chu - Chu Hoàng Anh] OB-L3 H1 (L-331) — migrate also made the system logins <role>_sys and the database's system role (owner a member): they go first
  const sysRoles = (await q(base, "SELECT r.rolname FROM pg_auth_members m JOIN pg_roles r ON r.oid = m.roleid JOIN pg_roles u ON u.oid = m.member WHERE u.rolname = $1 AND r.rolname LIKE 'bizcity\\_sys\\_%'", [OWN]).catch(() => [])).map((x) => x.rolname);
  for (const r of [`${RT}_sys`, `${OLD}_sys`, ...sysRoles, RT, OLD, OWN]) await q(base, `DO $$ BEGIN IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${r}') THEN EXECUTE 'DROP ROLE ${r}'; END IF; END $$`).catch(() => {});
};

function child(file, env) {
  return new Promise((resolve) => {
    const e = { ...process.env, OTEL_SDK_DISABLED: 'true', ...env };
    for (const k of ['DB_SET_ROLE', 'APP_RUNTIME_ROLE', 'APP_RUNTIME_PASSWORD', 'BIZCITY_TEST_VAI']) if (!(k in env)) delete e[k];
    const p = spawn(process.execPath, [file], { env: e, stdio: ['ignore', 'pipe', 'pipe'] });
    children.add(p);
    let out = '';
    p.stdout.on('data', (b) => { out += b; }); p.stderr.on('data', (b) => { out += b; });
    const t = setTimeout(() => p.kill('SIGKILL'), 120_000);
    p.on('exit', (code) => {
      clearTimeout(t); children.delete(p);
      const line = (k) => out.split('\n').find((l) => l.startsWith(`${k} `))?.slice(k.length + 1);
      const probes = Object.fromEntries(out.split('\n').filter((l) => l.startsWith('PROBE ')).map((l) => l.split(' ').slice(1)));
      resolve({ code, out, ready: line('READY') ? JSON.parse(line('READY')) : null, probes, afterReset: line('AFTER_RESET') });
    });
  });
}
const migrate = (env) => child(MIGRATE, { DATABASE_URL: ownUrl, ...env });
const serve = (env) => child(ROLE_FIX, { AT17_PROFILE: 'production', ...env });
const DENIED = { create: '42501', drop: '42501', alter: '42501' };

before(async () => {
  if (skip) return;
  await dropRoles();
  adminUrl = await csdlTrong('oc_t_rtlogin');
  dbName = new URL(adminUrl).pathname.slice(1);
  await q(base, `CREATE ROLE ${OWN} LOGIN CREATEROLE NOSUPERUSER NOBYPASSRLS NOCREATEDB PASSWORD '${OWN_PW}'`);
  await q(base, `ALTER DATABASE ${dbName} OWNER TO ${OWN}`);
  await q(adminUrl, `ALTER SCHEMA public OWNER TO ${OWN}`);
  ownUrl = as(OWN, OWN_PW);
});
after(async () => {
  for (const c of children) c.kill('SIGKILL');
  if (skip) return;
  await q(base, `DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`).catch(() => {});
  await dropRoles();
});

test('RTLOGIN: migrate with APP_RUNTIME_PASSWORD ⇒ runtime role LOGIN; server logs in as it ⇒ READY, role pass, DDL refused, RESET ROLE stays; password nowhere', { skip, timeout: 300_000 }, async () => {
  const m = await migrate({ APP_RUNTIME_ROLE: RT, APP_RUNTIME_PASSWORD: PW });
  assert.equal(m.code, 0, m.out);
  assert.match(m.out, new RegExp(`LOG Vai chạy ${RT}: đăng nhập riêng`), m.out);
  const [r] = await q(base, 'SELECT rolcanlogin, rolsuper, rolcreaterole, rolbypassrls, rolcreatedb, rolpassword FROM pg_authid WHERE rolname = $1', [RT]);
  assert.deepEqual([r.rolcanlogin, r.rolsuper, r.rolcreaterole, r.rolbypassrls, r.rolcreatedb], [true, false, false, false, false]);
  assert.match(r.rolpassword, /^SCRAM-SHA-256\$4096:/, 'stored as a SCRAM verifier');
  assert.ok(!r.rolpassword.includes(PW));

  const s = await serve({ DATABASE_URL: as(RT, PW) });
  assert.ok(s.ready, s.out);
  assert.equal(s.ready.checks.role, 'pass', s.out);
  assert.equal(s.ready.ok, true, JSON.stringify(s.ready));
  for (const [k, v] of Object.entries(s.ready.checks)) assert.doesNotMatch(String(v), /^(warn|fail)/, `check ${k} = ${v}: state would not be READY`);
  assert.deepEqual(s.probes, DENIED, 'the runtime login cannot change the schema');
  assert.equal(s.afterReset, RT, 'RESET ROLE stays the runtime role: there is no privileged session user to climb back to');
  for (const o of [m.out, s.out]) assert.ok(!o.includes(PW), 'the runtime password never appears in output');
});

test('RTLOGIN: the core never sends the password as SQL text (only the SCRAM verifier), and its log does not carry it', { skip, timeout: 120_000 }, async () => {
  const { ensureRuntimeLogin } = await import('@bizcity/platform/db/runtime-role');
  const seen = [];
  const orig = pg.Client.prototype.query;
  pg.Client.prototype.query = function (text, values, ...rest) {
    seen.push(typeof text === 'string' ? text : text?.text ?? '', JSON.stringify(values ?? text?.values ?? []));
    return orig.call(this, text, values, ...rest);
  };
  const logs = [];
  try { await ensureRuntimeLogin(ownUrl, RT, PW, (x) => logs.push(x)); } finally { pg.Client.prototype.query = orig; }
  assert.ok(seen.some((t) => /ALTER ROLE .* LOGIN PASSWORD 'SCRAM-SHA-256\$4096:/.test(t)), 'the ALTER ROLE carries the verifier');
  assert.ok(!seen.some((t) => t.includes(PW)), 'no SQL text or parameter carries the password');
  assert.ok(!logs.join('\n').includes(PW));
  // the stored verifier is a working one: the role logs in with the password
  assert.deepEqual(await q(as(RT, PW), 'SELECT session_user::text AS s'), [{ s: RT }]);
});

test('RTLOGIN: a new password + migrate rotates it (old login refused, new one works)', { skip, timeout: 300_000 }, async () => {
  const m = await migrate({ APP_RUNTIME_ROLE: RT, APP_RUNTIME_PASSWORD: PW2 });
  assert.equal(m.code, 0, m.out);
  await assert.rejects(q(as(RT, PW), 'SELECT 1'), (e) => e.code === '28P01');
  assert.deepEqual(await q(as(RT, PW2), 'SELECT current_user::text AS u'), [{ u: RT }]);
});

test('RTLOGIN: an older app (no APP_RUNTIME_PASSWORD, DB_SET_ROLE from the owner login) keeps a NOLOGIN role and still starts, role = warn', { skip, timeout: 300_000 }, async () => {
  const m = await migrate({ APP_RUNTIME_ROLE: OLD });
  assert.equal(m.code, 0, m.out);
  assert.doesNotMatch(m.out, /đăng nhập riêng/);
  const [r] = await q(base, 'SELECT rolcanlogin FROM pg_roles WHERE rolname = $1', [OLD]);
  assert.equal(r.rolcanlogin, false, 'no password ⇒ the role is left NOLOGIN, as before');
  const s = await serve({ DATABASE_URL: ownUrl, DB_SET_ROLE: OLD });
  assert.ok(s.ready, s.out);
  assert.equal(s.ready.ok, true, 'still ready (serves requests)');
  assert.match(s.ready.checks.role, /^warn: .*UAR_ROLE_PRIVILEGED login role/, 'the existing warning, unchanged');
});

test('RTLOGIN: a bad password or a password without a role stops before connecting; the message never contains it', { skip, timeout: 120_000 }, async () => {
  const bad = 'short-and-has-dash';
  const a = await migrate({ APP_RUNTIME_ROLE: RT, APP_RUNTIME_PASSWORD: bad });
  assert.equal(a.code, 1, a.out);
  assert.match(a.out, /RUNTIME_ROLE_INVALID: runtime login password must match/);
  assert.ok(!a.out.includes(bad));
  const b = await migrate({ APP_RUNTIME_PASSWORD: PW });
  assert.equal(b.code, 1, b.out);
  assert.match(b.out, /APP_RUNTIME_PASSWORD is set but APP_RUNTIME_ROLE is not/);
  assert.ok(!b.out.includes(PW));
});
