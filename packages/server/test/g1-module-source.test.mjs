// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-31 12:42 AM Johnny Chu - Chu Hoàng Anh] OB-L4 G1 — core.module.list says where each module came from and what did not load (additive, optional fields):
//   source static | artifact (+ file, sha256, lock date), degraded[] recorded at install (CER-A2 degradation), notLoaded[]: a planned module the server did not load
//   (dev: not installed) and a module in module-artifacts.lock.json the app skipped at start (createServer({ skippedModules })), with the reason.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { csdlMoi, skip } from '../../platform/test/_csdl.mjs';

const url = await csdlMoi('oc_t_g1_module_source');
const pg = createRequire(new URL('../../platform/package.json', import.meta.url))('pg');
const S = await import('../dist/index.js');
const sdk = await import('../../module-sdk/dist/index.js');
const { hashModuleDir } = await import('../../platform/dist/core/module-registry.js');

const PASSWORD = 'G1-owner-password-2026!';
const root = mkdtempSync(path.join(tmpdir(), 'oc-g1-'));
const handles = [];
after(async () => { for (const h of handles) await h.close().catch(() => {}); });

/** A module in its own folder under the app root; `extra` goes into the manifest. */
function mod(key, extra = {}) {
  const dir = path.join(root, 'modules', key);
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, 'README.md'), `${key}\n`);
  const manifest = { contract: 'bizcity_module@1', id: `test.${key}`, key, kind: 'module', version: '1.2.0', label: key, description: `${key} module.`,
    owners: ['@opensilk-examples'], standard: '^1.0', requires: { capabilities: [] }, actions: [], ...extra };
  return { ...sdk.defineModule({ manifest, actions: [] }), dir };
}

test('G1: core.module.list — source, artifact digest + lock date, degraded, modules that did not load', { skip }, async () => {
  const st = mod('g1s');
  const art = mod('g1a', { requires: { capabilities: ['g1.mail'] }, degradation: { 'g1.mail': 'hide' } });
  const sha = hashModuleDir(art.dir);
  const lockedAt = '2026-12-30T10:00:00.000Z';
  const entry = { key: 'g1a', version: '1.2.0', dir: 'modules/g1a', file: 'g1a-1.2.0.tgz', sha256: sha, installedBy: 'test', installedAt: lockedAt };
  art.artifact = entry;
  const never = mod('g1x'); // planned, never installed ⇒ dev does not load it
  writeFileSync(path.join(root, 'module-artifacts.lock.json'), JSON.stringify({ schema: 'bizcity_module_artifacts@1', modules: [
    entry,
    { key: 'g1gone', version: '2.0.0', dir: 'modules/g1gone', file: 'g1gone-2.0.0.tgz', sha256: `sha256:${'ab'.repeat(32)}`, installedBy: 'test', installedAt: lockedAt },
  ] }, null, 2));

  const rep = await S.installModules([st, art], { by: 'test', policy: 'dev', host: { capabilities: [] }, sources: { g1a: { kind: 'artifact', file: entry.file, sha256: sha } } });
  assert.deepEqual(rep.errors, []);
  const c = new pg.Client({ connectionString: url }); await c.connect();
  try { await c.query("INSERT INTO tenants (id, code, name) VALUES ((SELECT coalesce(max(id), 0) + 1 FROM tenants), 'main', 'main') ON CONFLICT DO NOTHING"); } finally { await c.end(); }
  await S.createFirstOwner({ tenantCode: 'main', email: 'owner@main.local', password: PASSWORD, by: 'test' });

  const s = await S.createServer({ profile: 'dev', auth: true, root, modules: [st, art, never], skippedModules: [{ key: 'g1gone', reason: 'modules/g1gone is missing' }] });
  handles.push(s);
  const login = await s.app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { tenantCode: 'main', email: 'owner@main.local', password: PASSWORD } });
  assert.equal(login.statusCode, 200, login.body);
  const r = await s.app.inject({ method: 'GET', url: '/api/v1/modules', headers: { authorization: `Bearer ${login.json().data.accessToken}` } });
  assert.equal(r.statusCode, 200, r.body);
  const d = r.json().data;
  const byKey = Object.fromEntries(d.modules.map((m) => [m.key, m]));

  assert.equal(byKey.g1s.source, 'static');
  assert.equal(byKey.g1s.artifact, undefined, 'a static module has no artifact block');
  assert.deepEqual(byKey.g1s.degraded ?? [], []);

  assert.equal(byKey.g1a.source, 'artifact');
  assert.deepEqual(byKey.g1a.artifact, { file: 'g1a-1.2.0.tgz', sha256: sha, lockedAt });
  assert.deepEqual(byKey.g1a.degraded.map((x) => [x.need, x.mode]), [['g1.mail', 'hide']], 'the degradation recorded at install');

  const nl = Object.fromEntries((d.notLoaded ?? []).map((x) => [x.key, x]));
  assert.ok(nl.g1x, 'a planned module that is not installed is listed as not loaded: ' + JSON.stringify(d.notLoaded));
  assert.equal(nl.g1x.source, 'static');
  assert.match(nl.g1x.reason, /not installed/);
  assert.ok(nl.g1gone, 'a module in the lock that the app skipped is listed');
  assert.equal(nl.g1gone.source, 'artifact');
  assert.equal(nl.g1gone.sha256, `sha256:${'ab'.repeat(32)}`);
  assert.equal(nl.g1gone.version, '2.0.0');
  assert.equal(nl.g1gone.reason, 'modules/g1gone is missing');
  assert.equal(byKey.g1x, undefined, 'a module that did not load is not a row of modules');
});
