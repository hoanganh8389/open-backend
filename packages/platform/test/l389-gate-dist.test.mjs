// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-31 10:51 PM Johnny Chu - Chu Hoàng Anh] OB-L4 L-389 — the pre-merge gate passed PASS 42 on a partial build (server / testing / web-shell had no dist),
//   and another run went red only because a second build in the same worktree deleted module-sdk/dist halfway. The gate must check every dist of the build
//   chain BEFORE it runs anything (missing or older than its source ⇒ stop) and AFTER (gone or changed during the run ⇒ FAIL).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const TOOL = fileURLToPath(new URL('../../../tools/kiem-truoc-merge.mjs', import.meta.url));

/** A fake repo: root build script over @x/a and @x/b, each with src and (optionally) dist; one checker that writes a marker and may run a body. */
function repo({ dist = { a: true, b: true }, rmA = false } = {}) {
  const root = mkdtempSync(path.join(tmpdir(), 'kiem-l389-'));
  writeFileSync(path.join(root, 'package.json'), JSON.stringify({ scripts: { build: 'pnpm --filter @x/a run build && pnpm --filter @x/b run build' } }));
  const old = new Date(Date.now() - 60_000);
  for (const p of ['a', 'b']) {
    const d = path.join(root, 'packages', p);
    mkdirSync(path.join(d, 'src'), { recursive: true });
    writeFileSync(path.join(d, 'package.json'), JSON.stringify({ name: `@x/${p}` }));
    writeFileSync(path.join(d, 'src', 'i.ts'), 'export {};\n'); utimesSync(path.join(d, 'src', 'i.ts'), old, old);
    if (dist[p]) { mkdirSync(path.join(d, 'dist'), { recursive: true }); writeFileSync(path.join(d, 'dist', 'i.js'), 'export {};\n'); }
  }
  const marker = path.join(root, 'ran.txt');
  writeFileSync(path.join(root, 'may.mjs'), `import { writeFileSync, rmSync } from 'node:fs';\nwriteFileSync(${JSON.stringify(marker)}, 'x');\n${rmA ? `rmSync(${JSON.stringify(path.join(root, 'packages', 'a', 'dist'))}, { recursive: true, force: true });` : ''}\nconsole.log('ok — ĐẠT');\n`);
  writeFileSync(path.join(root, 'ds.json'), JSON.stringify([{ ten: 'may', tep: 'may.mjs', nhom: 'sau' }]));
  return { root, marker };
}
const gate = (root) => spawnSync(process.execPath, [TOOL, '--danh-sach', path.join(root, 'ds.json'), '--goc-dist', root], { encoding: 'utf8', env: { ...process.env, BIZCITY_PLATFORM_DIR: path.join(tmpdir(), 'khong-co-nen-' + process.pid) } });

test('every dist present and newer than its source ⇒ the gate runs and passes', () => {
  const { root, marker } = repo();
  const r = gate(root);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(existsSync(marker));
  assert.match(r.stdout, /dist: 2 gói/);
});

test('a package of the build chain has no dist ⇒ the gate stops before running anything', () => {
  const { root, marker } = repo({ dist: { a: true, b: false } });
  const r = gate(root);
  assert.equal(r.status, 1, r.stdout);
  assert.equal(existsSync(marker), false, 'no checker may run on a partial build');
  assert.match(r.stdout, /packages\/b.*(thiếu|missing) dist/);
});

test('a dist older than its source (not rebuilt after a merge) ⇒ the gate stops', () => {
  const { root, marker } = repo();
  const src = path.join(root, 'packages', 'a', 'src', 'i.ts'); const later = new Date(Date.now() + 60_000); utimesSync(src, later, later);
  const r = gate(root);
  assert.equal(r.status, 1, r.stdout);
  assert.equal(existsSync(marker), false);
  assert.match(r.stdout, /packages\/a.*cũ hơn/);
});

test('a dist deleted or rebuilt while the gate runs ⇒ FAIL even when every checker passed', () => {
  const { root } = repo({ rmA: true });
  const r = gate(root);
  assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /packages\/a.*đổi trong lúc chạy/);
  assert.match(r.stdout, /FAIL chặn 1/);
  rmSync(root, { recursive: true, force: true });
});
