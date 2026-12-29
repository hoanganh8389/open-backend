// [2026-12-29 11:32 AM Johnny Chu - Chu Hoàng Anh] OB-L2-LEAN02 — LEAN-02: the agreed runtime (owner 2026-12-29) = Node.js >= 22.12 + PostgreSQL >= 15, no other long-running service.
//   Proves: doctor fails below PostgreSQL 15 (boundary 14/15/16), every released @bizcity/* package (release tarballs) declares engines.node = doctor's fallback,
//   and the default instance (templates/tarball-app compose + Dockerfile) runs only the app on Node.js and PostgreSQL.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MIN_NODE, MIN_PG, pgVersionCheck } from '../src/doctor.mjs';

const REPO = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const read = (...p) => readFileSync(path.join(REPO, ...p), 'utf8');
const PUBLISHED = ['contracts', 'platform', 'module-sdk', 'server', 'testing', 'catalog', 'web-shell', 'cli'];

test('doctor: PostgreSQL 14 fails, 15 and 16 pass (server_version_num)', () => {
  assert.equal(MIN_PG, 15);
  const r14 = pgVersionCheck('140011', 'oc', false);
  assert.equal(r14.status, 'fail');
  assert.equal(r14.message, 'PostgreSQL 14 — needs PostgreSQL 15 or newer');
  assert.match(r14.remedy, /upgrade to PostgreSQL 15 or newer/);
  assert.equal(pgVersionCheck('150000', 'oc', false).status, 'pass');
  assert.equal(pgVersionCheck('160004', 'oc', true).status, 'pass');
});

test('every released @bizcity/* package (release tarballs) declares engines.node = doctor fallback = root', () => {
  assert.equal(MIN_NODE, '>=22.12');
  assert.equal(JSON.parse(read('package.json')).engines?.node, MIN_NODE);
  for (const p of PUBLISHED) {
    const pj = JSON.parse(read('packages', p, 'package.json'));
    assert.equal(pj.engines?.node, MIN_NODE, p + ' engines.node');
  }
});

/** Services of a compose file: name → { image, restart, build }. Only the two-space service level is read. */
export function composeServices(text) {
  const out = {}; let inServices = false; let cur = null;
  for (const line of text.split(/\r?\n/)) {
    if (/^\S/.test(line)) { inServices = line.startsWith('services:'); cur = null; continue; }
    if (!inServices) continue;
    const s = line.match(/^ {2}([A-Za-z0-9_-]+):\s*$/);
    if (s) { cur = out[s[1]] = {}; continue; }
    const kv = cur && line.match(/^ {4}(image|restart|build):\s*(.*)$/);
    if (kv) cur[kv[1]] = kv[2].replace(/^"(.*)"$/, '$1');
  }
  return out;
}

test('default instance: long-running services are exactly db + app; db is PostgreSQL >= 15; app image is Node 22', () => {
  const svc = composeServices(read('templates', 'tarball-app', 'compose.yaml'));
  const longRunning = Object.keys(svc).filter((n) => (svc[n].restart ?? 'no') !== 'no').sort();
  assert.deepEqual(longRunning, ['app', 'db']);
  assert.equal(svc.setup?.restart, 'no', 'setup is one-shot');
  const pgMajor = Number(svc.db.image.match(/^postgres:(\d+)/)?.[1]);
  assert.ok(pgMajor >= MIN_PG, 'db image ' + svc.db.image);
  const docker = read('templates', 'tarball-app', 'Dockerfile');
  const nodeArg = docker.match(/^ARG NODE_VERSION=(\d+)/m)?.[1];
  assert.ok(Number(nodeArg) >= 22, 'NODE_VERSION ' + nodeArg);
  const froms = docker.match(/^FROM .*/gm);
  assert.ok(froms.length > 0 && froms.every((f) => /^FROM node:\$\{NODE_VERSION\}/.test(f)), froms.join(' | '));
});

test('the gate definition is written in the maturity README', () => {
  const md = read('docs', 'backend-maturity', 'README.md');
  assert.match(md, /\*\*LEAN-02 — agreed runtime\*\* = Node\.js >= 22\.12 \+ PostgreSQL >= 15, no other long-running service\. Who: owner · when: 2026-12-29 · source: decision/);
});

// [2026-12-29 12:19 PM Johnny Chu - Chu Hoàng Anh] OB-L2-LEAN02b — app templates declare the same runtime as the core: `bizcity init` copies tarball-app; the others are copied by hand.
const APP_TEMPLATES = ['tarball-app', 'extension-app', 'workspace-app'];
test('every app template package.json declares engines.node = MIN_NODE', () => {
  for (const t of APP_TEMPLATES) assert.equal(JSON.parse(read('templates', t, 'package.json')).engines?.node, MIN_NODE, t + ' engines.node');
});
