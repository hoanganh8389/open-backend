// [2026-12-30 08:25 PM Johnny Chu - Chu Hoàng Anh] OB-L2-RTLOGIN — owner 2026-12-30 (option 3): `bizcity init` writes a separate runtime login.
//   No database here (the real login, READY and role = pass: ob01-r2-init.test.mjs and packages/server/test/rtlogin-runtime-login.test.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { envText, renderInit, runEnvText, runtimePassword, runtimeUrl } from '../src/init.mjs';
import { RUNTIME_PASSWORD_RE } from '../../platform/dist/db/runtime-role.js';

test('runtime password: 48 hex, fresh each call, accepted by the core check', () => {
  const a = runtimePassword(), b = runtimePassword();
  assert.match(a, /^[0-9a-f]{48}$/);
  assert.notEqual(a, b);
  assert.match(a, RUNTIME_PASSWORD_RE);
});

test('runtimeUrl: same host, port, database and options; user and password replaced; null when it cannot be built', () => {
  const u = new URL(runtimeUrl('postgres://own:secret@db.example:6543/myapp?sslmode=require', 'myapp_runtime', 'abc123'));
  assert.deepEqual([u.protocol, u.username, u.password, u.hostname, u.port, u.pathname, u.searchParams.get('sslmode')], ['postgres:', 'myapp_runtime', 'abc123', 'db.example', '6543', '/myapp', 'require']);
  assert.equal(runtimeUrl(null, 'r', 'p'), null);
  assert.equal(runtimeUrl('not a url', 'r', 'p'), null);
  assert.equal(runtimeUrl('mysql://a:b@h/d', 'r', 'p'), null);
});

test('.env has APP_RUNTIME_PASSWORD; .env.run has the runtime login as DATABASE_URL, and DB_SET_ROLE = the runtime role', () => {
  const pw = runtimePassword();
  const env = envText({ databaseUrl: 'postgres://own:secret@127.0.0.1:5432/app', runtimeRole: 'app_runtime', port: 4100, password: pw });
  assert.match(env, new RegExp(`^APP_RUNTIME_PASSWORD=${pw}$`, 'm'));
  assert.match(env, /^APP_RUNTIME_ROLE=app_runtime$/m);
  assert.match(env, /^DATABASE_URL=postgres:\/\/own:secret@/m, '.env keeps the owner login for migrate / install / bootstrap');
  const run = runEnvText({ databaseUrl: 'postgres://own:secret@127.0.0.1:5432/app', runtimeRole: 'app_runtime', password: pw });
  assert.match(run, new RegExp(`^DATABASE_URL=postgres://app_runtime:${pw}@127\\.0\\.0\\.1:5432/app$`, 'm'));
  // [2026-12-31 02:14 AM Johnny Chu - Chu Hoàng Anh] OB-L2 QS-EXPORTED-OWNER — DB_SET_ROLE stays: an exported owner DATABASE_URL wins over .env.run (OB-L3 J01)
  assert.match(run, /^DB_SET_ROLE=app_runtime$/m);
  assert.doesNotMatch(run, /own:secret/, 'the owner password is not copied into .env.run');
});

test('without DATABASE_URL at init: .env.run keeps DB_SET_ROLE (older way) and says how to switch, without the password', () => {
  const pw = runtimePassword();
  const run = runEnvText({ databaseUrl: null, runtimeRole: 'app_runtime', password: pw });
  assert.match(run, /^DB_SET_ROLE=app_runtime$/m);
  assert.doesNotMatch(run, /^DATABASE_URL=/m);
  assert.ok(!run.includes(pw), 'the password stays in .env only');
  assert.match(run, /APP_RUNTIME_PASSWORD from \.env/);
});

test('renderInit never prints the runtime password, and says which login the server uses', () => {
  const base = { dir: '/x/app', core: 'file:/r/', runtimeRole: 'app_runtime', port: 4100, next: ['npm install'] };
  const on = renderInit({ ...base, databaseUrl: true, runtimeLogin: true });
  assert.match(on, /the server logs in as app_runtime/);
  assert.match(on, /APP_RUNTIME_PASSWORD generated/);
  const off = renderInit({ ...base, databaseUrl: false, runtimeLogin: false });
  assert.match(off, /DB_SET_ROLE=app_runtime/);
});

test('scramVerifier: PostgreSQL format SCRAM-SHA-256$<iter>:<salt>$<StoredKey>:<ServerKey> (a malformed one would be hashed again as a plain password)', async () => {
  const { scramVerifier } = await import('../../platform/dist/db/runtime-role.js');
  const v = scramVerifier('abcdefabcdefabcdefabcdefabcdef', Buffer.alloc(16, 7));
  assert.match(v, /^SCRAM-SHA-256\$4096:[A-Za-z0-9+/]{22}==\$[A-Za-z0-9+/]{43}=:[A-Za-z0-9+/]{43}=$/);
  assert.equal(v, scramVerifier('abcdefabcdefabcdefabcdefabcdef', Buffer.alloc(16, 7)), 'deterministic for a given salt');
  assert.notEqual(v.split('$')[2], scramVerifier('abcdefabcdefabcdefabcdefabcdeg', Buffer.alloc(16, 7)).split('$')[2]);
});
