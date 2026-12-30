// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-31 01:21 AM Johnny Chu - Chu Hoàng Anh] OB-L3 READY-PORT (OB-L0, L-305) — the three templates' main.mjs started on PORT=0 print the real bound address in
//   the READY line ("READY <state> http://127.0.0.1:<port>"; READY stays first and the state second, so existing readers still match), so a test or a runner
//   reads the port back instead of guessing a free one. With a migration pending, the NOT READY line names both ways out (the migrate operation, or an admin
//   signing in and applying it from the console in development, #1287) and also prints the address.
//   Each template is copied to a temp folder whose node_modules/@bizcity points at this repository's built packages (no pack, no install), on its own empty database.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { csdlTrong, skip } from '../../platform/test/_csdl.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const tmp = skip ? null : realpathSync(mkdtempSync(path.join(tmpdir(), 'oc-readyport-')));
after(() => { if (tmp) rmSync(tmp, { recursive: true, force: true, maxRetries: 5 }); });

const env = (url) => { const e = { ...process.env, DATABASE_URL: url, PORT: '0', OTEL_SDK_DISABLED: 'true', JWT_SECRET: 'readyport-'.padEnd(48, 'x') }; for (const k of ['DB_SET_ROLE', 'NODE_TEST_CONTEXT', 'HOST', 'NODE_ENV']) delete e[k]; return e; };
const run = (dir, args, url) => new Promise((ok) => { const c = spawn(process.execPath, args, { cwd: dir, env: env(url) }); let out = ''; c.stdout.on('data', (b) => { out += b; }); c.stderr.on('data', (b) => { out += b; }); c.on('exit', (code) => ok({ code, out })); });

/** Copy a template and link @bizcity/* to the repository's packages. */
function copyTemplate(name, as = name) {
  const dir = path.join(tmp, as);
  cpSync(path.join(REPO, 'templates', name), dir, { recursive: true, filter: (s) => !s.split(path.sep).includes('node_modules') });
  const nm = path.join(dir, 'node_modules', '@bizcity'); mkdirSync(nm, { recursive: true });
  for (const p of readdirSync(path.join(REPO, 'packages'))) symlinkSync(path.join(REPO, 'packages', p), path.join(nm, p), 'junction');
  // other direct dependencies of the template (workspace-app imports kysely): link the copy this repository installed
  const deps = Object.keys(JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8')).dependencies ?? {}).filter((d) => !d.startsWith('@bizcity/'));
  for (const d of deps) {
    const from = [path.join(REPO, 'node_modules', d), ...readdirSync(path.join(REPO, 'packages')).map((p) => path.join(REPO, 'packages', p, 'node_modules', d))].find((x) => existsSync(x));
    assert.ok(from, `${name} needs ${d}, not installed in this repository`);
    mkdirSync(path.dirname(path.join(dir, 'node_modules', d)), { recursive: true }); symlinkSync(from, path.join(dir, 'node_modules', d), 'junction');
  }
  return dir;
}

/** Start `node main.mjs`, wait for the first READY / NOT READY line (or exit), keep it running for `use`, then stop it. */
async function started(dir, url, use) {
  const child = spawn(process.execPath, ['main.mjs'], { cwd: dir, env: env(url) });
  let out = ''; child.stdout.on('data', (b) => { out += b; }); child.stderr.on('data', (b) => { out += b; });
  const exited = new Promise((ok) => child.on('exit', ok));
  try {
    for (let i = 0; i < 600 && !/^(NOT )?READY .*$/m.test(out) && child.exitCode === null; i += 1) await new Promise((ok) => setTimeout(ok, 100));
    const line = /^(?:NOT )?READY .*$/m.exec(out)?.[0];
    assert.ok(line, `no READY line:\n${out.slice(-1500)}`);
    await use(line);
  } finally { child.kill(); await exited; }
}

for (const name of ['tarball-app', 'workspace-app', 'extension-app']) {
  test(`${name}: PORT=0 ⇒ the READY line carries the real bound address, and the app answers on it`, { skip, timeout: 180_000 }, async () => {
    const dir = copyTemplate(name), url = await csdlTrong(`readyport_${name.replace('-', '_')}`);
    const m = await run(dir, ['ops.mjs', 'migrate'], url);
    assert.equal(m.code, 0, m.out.slice(-1500));
    await started(dir, url, async (line) => {
      const hit = /^READY (READY|DEGRADED) http:\/\/127\.0\.0\.1:(\d+)$/.exec(line);
      assert.ok(hit, `READY line without the address: ${line}`);
      const port = Number(hit[2]); assert.ok(port > 0, line);
      const r = await fetch(`http://127.0.0.1:${port}/api/v1/system/health`);
      assert.equal(r.status, 200, `health on the printed port ${port}`);
    });
  });
}

test('tarball-app with a migration pending ⇒ NOT READY names both ways out and the address', { skip, timeout: 180_000 }, async () => {
  const dir = copyTemplate('tarball-app', 'tarball-app-pending'), url = await csdlTrong('readyport_pending');
  assert.equal((await run(dir, ['ops.mjs', 'migrate'], url)).code, 0);
  writeFileSync(path.join(dir, 'migrations', '0999_readyport_pending.sql'), 'CREATE TABLE readyport_probe (id int);\n');
  await started(dir, url, async (line) => {
    const hit = /^NOT READY UAR_SCHEMA_PENDING \((READY|DEGRADED)\) http:\/\/127\.0\.0\.1:(\d+) — (.+)$/.exec(line);
    assert.ok(hit, `NOT READY line: ${line}`);
    assert.match(hit[3], /run the migrate operation/);
    assert.match(hit[3], /sign in as an admin and apply it from the console \(development only\)/);
    const r = await fetch(`http://127.0.0.1:${hit[2]}/api/v1/system/health/ready`);
    assert.equal(r.status, 503, 'readiness on the printed port says not ready');
  });
});
