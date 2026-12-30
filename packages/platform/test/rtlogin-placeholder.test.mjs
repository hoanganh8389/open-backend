// [2026-12-30 11:19 PM Johnny Chu - Chu Hoàng Anh] OB-L2-RTLOGIN-COMPOSE — owner 2026-12-30 via OB-L0: an .env copied from templates/tarball-app/.env.example
//   unchanged must not run as a real secret. NODE_ENV=production ⇒ loadEnv stops (EnvError ⇒ UAR_CONFIG_MISSING at the entry point) naming each variable that
//   still holds a "replace-with…" value (JWT_SECRET, APP_RUNTIME_PASSWORD, BIZCITY_SECRETS_KEY, the password inside DATABASE_URL = POSTGRES_PASSWORD of the
//   template). Other NODE_ENV ⇒ one warning line on stderr, names only, never the value. Each case is a fresh child process (env is loaded once per process).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const ENV_URL = new URL('../dist/config/env.js', import.meta.url).href;
const EXAMPLE = readFileSync(new URL('../../../templates/tarball-app/.env.example', import.meta.url), 'utf8');
const ex = (k) => EXAMPLE.match(new RegExp(`^#?\\s*${k}=(.*)$`, 'm'))?.[1].trim();
const BASE = { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, DATABASE_URL: 'postgres://u:Real0pw9x@localhost:5432/app', NODE_ENV: 'production', JWT_SECRET: 'khoa-rieng-0123456789abcdef-0123456789' };

function run(extra) {
  const code = `import(${JSON.stringify(ENV_URL)}).then((m) => { m.assertEnv(); console.log('OK'); }).catch((e) => { console.log('LOI ' + e.message); });`;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', code], { env: { ...BASE, ...extra }, encoding: 'utf8' });
  return { out: (r.stdout ?? '').trim(), err: r.stderr ?? '' };
}

test('the template .env.example placeholders all start with replace-with (so the guard recognises them)', () => {
  for (const k of ['POSTGRES_PASSWORD', 'JWT_SECRET', 'APP_RUNTIME_PASSWORD']) assert.match(ex(k) ?? '', /^replace-with/, k);
  assert.doesNotMatch(EXAMPLE, /^APP_RUNTIME_PASSWORD=/m, 'the runtime password line ships commented out: an unchanged copy keeps the old login, not a known password');
});

test('production + real values ⇒ starts, no warning', () => {
  const r = run({});
  assert.equal(r.out, 'OK');
  assert.doesNotMatch(r.err, /replace-with/);
});

test('production + JWT_SECRET from .env.example ⇒ refused, names JWT_SECRET', () => {
  assert.match(run({ JWT_SECRET: ex('JWT_SECRET') }).out, /^LOI .*JWT_SECRET vẫn là giá trị mẫu/);
});

test('production + POSTGRES_PASSWORD from .env.example inside DATABASE_URL ⇒ refused, names the URL password, not the value', () => {
  const r = run({ DATABASE_URL: `postgres://app_owner:${ex('POSTGRES_PASSWORD')}@db:5432/myapp` });
  assert.match(r.out, /^LOI .*DATABASE_URL \(password\) vẫn là giá trị mẫu/);
  assert.ok(!r.out.includes(ex('POSTGRES_PASSWORD')));
});

test('production + APP_RUNTIME_PASSWORD (or a runtime login URL) left at the placeholder ⇒ refused', () => {
  assert.match(run({ APP_RUNTIME_PASSWORD: ex('APP_RUNTIME_PASSWORD') }).out, /^LOI .*APP_RUNTIME_PASSWORD/);
  assert.match(run({ DATABASE_URL: `postgres://myapp_runtime:${ex('APP_RUNTIME_PASSWORD')}@db:5432/myapp` }).out, /^LOI .*DATABASE_URL \(password\)/);
});

test('production + every placeholder unchanged ⇒ one message listing them all', () => {
  const r = run({ JWT_SECRET: ex('JWT_SECRET'), DATABASE_URL: `postgres://app_owner:${ex('POSTGRES_PASSWORD')}@db:5432/myapp`, APP_RUNTIME_PASSWORD: ex('APP_RUNTIME_PASSWORD') });
  assert.match(r.out, /^LOI .*JWT_SECRET, APP_RUNTIME_PASSWORD, DATABASE_URL \(password\) vẫn là giá trị mẫu/);
});

test('development + a placeholder ⇒ starts, one warning on stderr with names only', () => {
  const r = run({ NODE_ENV: 'development', JWT_SECRET: ex('JWT_SECRET') });
  assert.equal(r.out, 'OK');
  assert.equal(r.err.match(/cảnh báo: JWT_SECRET vẫn là giá trị mẫu/g)?.length, 1, r.err);
  assert.ok(!r.err.includes(ex('JWT_SECRET')), 'the value is never printed');
});

test('placeholderSecrets: case and separator variants; unrelated values pass', async () => {
  const { placeholderSecrets } = await import(ENV_URL);
  assert.deepEqual(placeholderSecrets({ JWT_SECRET: 'ReplaceWithSomething-long-enough', APP_RUNTIME_PASSWORD: 'replace_with_x', BIZCITY_SECRETS_KEY: 'replacewithkey' }), ['JWT_SECRET', 'APP_RUNTIME_PASSWORD', 'BIZCITY_SECRETS_KEY']);
  assert.deepEqual(placeholderSecrets({ JWT_SECRET: 'a-replace-with-in-the-middle-is-fine', DATABASE_URL: 'postgres://u:p@h/db', CONTROL_DATABASE_URL: 'not a url' }), []);
});
