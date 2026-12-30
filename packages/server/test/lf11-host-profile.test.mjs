// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-31 01:42 AM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-11 slice 2 — host profile of the Lean template, read from its files (no Docker needed):
//   the runtime image runs as a non-root user; only the app service publishes a port, bound to 127.0.0.1 unless APP_BIND says otherwise;
//   PostgreSQL and the setup job publish nothing; no service runs privileged, in host network mode, or with the Docker socket mounted.
//   The running stack is checked with Docker by packages/server/test/ob15-compose.test.mjs (not in the board checks: it needs Docker).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const YAML = createRequire(new URL('../../platform/package.json', import.meta.url))('yaml');
const TPL = new URL('../../../templates/tarball-app/', import.meta.url);
const dockerfile = readFileSync(new URL('Dockerfile', TPL), 'utf8');
const compose = YAML.parse(readFileSync(new URL('compose.yaml', TPL), 'utf8'));

/** The instructions of the last stage of a Dockerfile (the image that runs). */
function lastStage(text) {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
  const from = lines.map((l, i) => (/^FROM\s/i.test(l) ? i : -1)).filter((i) => i >= 0).at(-1);
  return lines.slice(from);
}

test('LF-11 host profile: the runtime image runs as a non-root user', () => {
  const stage = lastStage(dockerfile);
  const users = stage.filter((l) => /^USER\s/i.test(l)).map((l) => l.split(/\s+/)[1]);
  assert.ok(users.length >= 1, 'the runtime stage sets USER');
  const u = users.at(-1);
  assert.ok(!['root', '0', '0:0'].includes(u), `runs as ${u}`);
  const cmdAt = stage.findIndex((l) => /^CMD\s/i.test(l));
  const userAt = stage.findLastIndex((l) => /^USER\s/i.test(l));
  assert.ok(userAt >= 0 && userAt < cmdAt, 'USER is set before CMD');
});

test('LF-11 host profile: only the app publishes a port, bound to 127.0.0.1 by default; no privileged, host network or Docker socket', () => {
  const services = compose.services;
  assert.deepEqual(Object.keys(services).sort(), ['app', 'db', 'setup']);
  for (const [name, s] of Object.entries(services)) {
    if (name !== 'app') assert.equal(s.ports, undefined, `${name} publishes no port`);
    assert.notEqual(s.privileged, true, `${name} is not privileged`);
    assert.notEqual(s.network_mode, 'host', `${name} is not in host network mode`);
    for (const v of s.volumes ?? []) assert.ok(!String(typeof v === 'string' ? v : v.source).includes('docker.sock'), `${name} does not mount the Docker socket`);
  }
  const ports = services.app.ports;
  assert.equal(ports.length, 1, 'one published port');
  const m = /^\$\{APP_BIND:-([^}]+)\}:\$\{APP_PORT:-(\d+)\}:(\d+)$/.exec(String(ports[0]));
  assert.ok(m, `the port line names its bind address: ${ports[0]}`);
  assert.equal(m[1], '127.0.0.1', 'bound to 127.0.0.1 unless APP_BIND says otherwise');
  assert.equal(m[3], '4100');
});
