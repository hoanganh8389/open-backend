// [2026-12-30 11:11 PM Johnny Chu - Chu Hoàng Anh] OB-L2-RTLOGIN-COMPOSE — owner 2026-12-30 (option 3), follow-up for the container template:
//   templates/tarball-app compose.yaml resolved by `docker compose config` with and without APP_RUNTIME_PASSWORD in .env, then the app's
//   start command run by sh with that environment. With the password: DATABASE_URL = runtime login, no DB_SET_ROLE, the owner password
//   is nowhere in the app's environment. Without it (an .env from before): owner login + DB_SET_ROLE, as before. No database needed;
//   the real compose run of both cases is packages/server/test/rtlogin-compose.test.mjs. No Docker ⇒ SKIP (not a PASS).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const COMPOSE = path.join(REPO, 'templates', 'tarball-app', 'compose.yaml');
const docker = spawnSync('docker', ['compose', 'version'], { encoding: 'utf8', timeout: 30_000 });
const skip = docker.status !== 0 ? 'docker compose is not available' : false;
const BASE = { POSTGRES_USER: 'own1', POSTGRES_PASSWORD: 'OwnerSecret9x', POSTGRES_DB: 'db1', APP_RUNTIME_ROLE: 'rt1', JWT_SECRET: 'j'.repeat(40) };
const RT_PW = 'RuntimeSecret0123456789ab';

function resolve(env) {
  const dir = mkdtempSync(path.join(tmpdir(), 'oc-rtlc-'));
  try {
    const file = path.join(dir, '.env');
    writeFileSync(file, Object.entries(env).map(([k, v]) => `${k}=${v}`).join('\n') + '\n');
    const clean = Object.fromEntries(Object.entries(process.env).filter(([k]) => !(k in BASE) && k !== 'APP_RUNTIME_PASSWORD'));
    const r = spawnSync('docker', ['compose', '-f', COMPOSE, '--env-file', file, 'config', '--format', 'json'], { encoding: 'utf8', env: clean, timeout: 60_000 });
    assert.equal(r.status, 0, r.stderr);
    return JSON.parse(r.stdout).services;
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

// the start command as the container's sh would run it ($$ is compose's escape for $), with node main.mjs replaced by an env dump
function startEnv(app) {
  const [shell, flag, script] = app.command;
  assert.deepEqual([shell, flag], ['sh', '-c']);
  assert.match(script, /exec node main\.mjs$/);
  const probe = script.replace(/\$\$/g, '$').replace(/exec node main\.mjs$/, 'exec "$NODE_BIN" -e "process.stdout.write(JSON.stringify(process.env))"');
  const env = { PATH: process.env.PATH, NODE_BIN: process.execPath, ...app.environment };
  const r = spawnSync('sh', ['-c', probe], { encoding: 'utf8', env, timeout: 30_000 });
  assert.equal(r.status, 0, r.stderr);
  const out = JSON.parse(r.stdout);
  delete out.PATH; delete out.NODE_BIN;
  return out;
}

test('new .env (APP_RUNTIME_PASSWORD set): setup passes it to migrate; the app logs in as the runtime role, no DB_SET_ROLE, no owner password', { skip }, () => {
  const svc = resolve({ ...BASE, APP_RUNTIME_PASSWORD: RT_PW });
  assert.equal(svc.setup.environment.APP_RUNTIME_PASSWORD, RT_PW);
  assert.equal(svc.setup.environment.DATABASE_URL, 'postgres://own1:OwnerSecret9x@db:5432/db1', 'setup keeps the migration (owner) login');
  assert.ok(!JSON.stringify(svc.app).includes(BASE.POSTGRES_PASSWORD), 'the app service never receives the owner password');
  const env = startEnv(svc.app);
  assert.equal(env.DATABASE_URL, `postgres://rt1:${RT_PW}@db:5432/db1`);
  assert.equal(env.DB_SET_ROLE, undefined);
  assert.equal(env.RUNTIME_LOGIN_URL, undefined);
  assert.equal(env.LEGACY_LOGIN_URL, undefined);
  assert.equal(env.JWT_SECRET, BASE.JWT_SECRET);
});

test('older .env (no APP_RUNTIME_PASSWORD): role stays NOLOGIN; the app keeps the owner login + DB_SET_ROLE (health role = warn), as before', { skip }, () => {
  const svc = resolve(BASE);
  assert.equal(svc.setup.environment.APP_RUNTIME_PASSWORD, '', 'empty ⇒ migrate does not give LOGIN');
  const env = startEnv(svc.app);
  assert.equal(env.DATABASE_URL, 'postgres://own1:OwnerSecret9x@db:5432/db1');
  assert.equal(env.DB_SET_ROLE, 'rt1');
  assert.equal(env.RUNTIME_LOGIN_URL, undefined);
  assert.equal(env.LEGACY_LOGIN_URL, undefined);
});

test('an empty APP_RUNTIME_PASSWORD= line counts as unset (fallback, not a login with an empty password)', { skip }, () => {
  const env = startEnv(resolve({ ...BASE, APP_RUNTIME_PASSWORD: '' }).app);
  assert.equal(env.DB_SET_ROLE, 'rt1');
  assert.match(env.DATABASE_URL, /^postgres:\/\/own1:/);
});

test('.env.example ships the APP_RUNTIME_PASSWORD line commented out with a replace-with placeholder (an unchanged copy keeps the old login; the platform env guard refuses the placeholder in production)', () => {
  const ex = readFileSync(path.join(REPO, 'templates', 'tarball-app', '.env.example'), 'utf8');
  assert.doesNotMatch(ex, /^APP_RUNTIME_PASSWORD=/m);
  assert.match(ex, /^# APP_RUNTIME_PASSWORD=replace-with-/m);
});
