// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-30 10:43 PM Johnny Chu - Chu Hoàng Anh] L-305 — startOnFreePort: cổng bị giành trước khi tiến trình con bind ⇒ thử cổng khác (tối đa 5 lần),
//   mỗi lần thử lại có một dòng [port-retry] ở stderr; lỗi khác không bị nuốt. Không cần CSDL.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createServer, connect } from 'node:net';
import { freePort, startOnFreePort, startOnPortZero, withPortRetry } from './_port-retry.mjs';

// tiến trình con giả một app: nghe PORT, in READY; cổng bận ⇒ thoát với lỗi EADDRINUSE như app thật
const APP = "const s=require('node:net').createServer();s.on('error',(e)=>{console.error(e.message);process.exit(1)});s.listen(Number(process.env.PORT),'127.0.0.1',()=>console.log('READY'));";
const appAt = (port) => spawn(process.execPath, ['-e', APP], { env: { ...process.env, PORT: String(port) }, stdio: ['ignore', 'pipe', 'pipe'] });
const hold = (port) => new Promise((ok, no) => { const s = createServer(); s.once('error', no); s.listen(port, '127.0.0.1', () => ok(s)); });
const stop = async (s) => { s.child.kill(); await s.done; };

test('the port the test picked is taken before the app binds ⇒ old pre-pick path fails, helper retries on a new port and logs it', async () => {
  const p = await freePort();
  const blocker = await hold(p); // another process wins the race
  try {
    // old pattern: spawn on the pre-picked port ⇒ EADDRINUSE, no READY
    const old = appAt(p); let out = ''; old.stderr.on('data', (b) => { out += b; }); old.stdout.on('data', (b) => { out += b; });
    const code = await new Promise((ok) => old.once('exit', ok));
    assert.notEqual(code, 0); assert.match(out, /EADDRINUSE/);
    // helper: same first port, recovers
    const logs = []; const w = process.stderr.write.bind(process.stderr); process.stderr.write = (x, ...a) => { logs.push(String(x)); return w(x, ...a); };
    let s;
    try { s = await startOnFreePort(appAt, { port: p, label: 'fake app' }); } finally { process.stderr.write = w; }
    try {
      assert.match(s.out(), /READY/); assert.notEqual(s.port, p);
      assert.equal(logs.filter((l) => l.includes(`[port-retry] fake app: port ${p} taken (EADDRINUSE), retry 1/4`)).length, 1, 'each retry is logged');
    } finally { await stop(s); }
  } finally { blocker.close(); }
});

test('a free port starts first time without a retry line; an exit for another reason is returned, not retried', async () => {
  const s = await startOnFreePort(appAt, { label: 'fake app' });
  try { assert.match(s.out(), /READY/); } finally { await stop(s); }
  let n = 0;
  const bad = await startOnFreePort(() => { n += 1; return spawn(process.execPath, ['-e', "console.error('boom'); process.exit(3)"], { stdio: ['ignore', 'pipe', 'pipe'] }); }, { label: 'broken' });
  assert.equal(n, 1, 'no retry on a non-port error'); assert.equal(await bad.done, 3); assert.match(bad.out(), /boom/);
});

test('at most 5 tries, then the last attempt is returned for the test to assert on', async () => {
  let n = 0;
  const s = await startOnFreePort(() => { n += 1; return spawn(process.execPath, ['-e', "console.error('listen EADDRINUSE: address already in use'); process.exit(1)"], { stdio: ['ignore', 'pipe', 'pipe'] }); }, { label: 'always busy' });
  assert.equal(n, 5); assert.doesNotMatch(s.out(), /READY/);
});

test('PORT_RETRY_CHIEM=1 forces the collision on the first try and the helper still reaches READY (the switch the PR uses as proof)', () => {
  const code = [
    "import { spawn } from 'node:child_process';",
    'const { startOnFreePort } = await import(process.argv[1]);',
    "const s = await startOnFreePort((p) => spawn(process.execPath, ['-e', process.argv[2]], { env: { ...process.env, PORT: String(p) }, stdio: ['ignore', 'pipe', 'pipe'] }), { label: 'forced' });",
    "console.log(/READY/.test(s.out()) ? 'READY-OK' : 'NOT-READY'); s.child.kill(); process.exit(0);",
  ].join('\n');
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', code, new URL('./_port-retry.mjs', import.meta.url).href, APP], { env: { ...process.env, PORT_RETRY_CHIEM: '1' }, encoding: 'utf8', timeout: 60_000 });
  assert.match(r.stdout, /READY-OK/, r.stdout + r.stderr);
  assert.match(r.stderr, /\[port-retry\] forced: port \d+ taken \(EADDRINUSE\), retry 1\/4/);
});

// [2026-12-30 11:16 PM Johnny Chu - Chu Hoàng Anh] L-305 lát server — withPortRetry: thử lại khi attempt báo cổng bị giành, có log, trần 5 lần
test('withPortRetry: retries a taken port on a new one, logs it, keeps the cap', async () => {
  const p = await freePort(); const seen = [];
  const logs = []; const w = process.stderr.write.bind(process.stderr); process.stderr.write = (x, ...a) => { logs.push(String(x)); return w(x, ...a); };
  let r, capped;
  try {
    r = await withPortRetry(async (port) => { seen.push(port); return { taken: port === p, value: `on ${port}` }; }, { port: p, label: 'compose' });
    capped = await withPortRetry(async () => ({ taken: true, value: 'x' }), { label: 'busy' });
  } finally { process.stderr.write = w; }
  assert.equal(seen[0], p); assert.notEqual(r.port, p); assert.equal(r.value, `on ${r.port}`);
  assert.equal(logs.filter((l) => l.startsWith(`[port-retry] compose: port ${p} taken, retry 1/4`)).length, 1);
  assert.equal(logs.filter((l) => l.startsWith('[port-retry] busy:')).length, 4, 'four retries, five tries in all');
  assert.equal(capped.value, 'x');
});

// [2026-12-31 01:50 AM Johnny Chu - Chu Hoàng Anh] L-305 cổng 0 — startOnPortZero: app bind PORT=0, cổng đọc từ dòng READY (khuôn #1292)
const APP0 = (line) => `const s=require('node:net').createServer();s.listen(Number(process.env.PORT),'127.0.0.1',()=>console.log(${line}));`;
const app0 = (line) => (port) => spawn(process.execPath, ['-e', APP0(line)], { env: { ...process.env, PORT: String(port) }, stdio: ['ignore', 'pipe', 'pipe'] });

test('startOnPortZero: the app binds port 0 and the port is read back from the READY line; the app answers on it', async () => {
  const s = await startOnPortZero(app0("'READY READY http://127.0.0.1:'+s.address().port"), { label: 't' });
  try {
    assert.ok(s.port > 0, s.out());
    await new Promise((ok, no) => { const c = connect(s.port, '127.0.0.1', () => { c.end(); ok(); }); c.once('error', no); });
  } finally { await stop(s); }
});

test('startOnPortZero: a READY line without an address stops the app and throws (no guessed port); an exit before READY returns port null', async () => {
  await assert.rejects(startOnPortZero(app0("'READY READY'"), { label: 'old' }), /READY line has no address/);
  const gone = await startOnPortZero(() => spawn(process.execPath, ['-e', 'console.log("REFUSED");process.exit(2)'], { stdio: ['ignore', 'pipe', 'pipe'] }), { label: 'refused' });
  assert.equal(gone.port, null);
  assert.equal(await gone.done, 2);
});
