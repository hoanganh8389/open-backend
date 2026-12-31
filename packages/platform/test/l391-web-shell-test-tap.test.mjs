// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2027-01-01 12:00 AM Johnny Chu - Chu Hoàng Anh] OB-L4 L-391 — kiem-web-shell-test printed only "not ok <n> - <file>" (and 5 stderr lines), so a failure under
//   gate load (loc-cot, tim-ban-ghi, 2026-12-31) left no error text and could not be diagnosed. It must keep the full TAP of every failing file in a file
//   under the OS temp dir and print the path.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const TOOL = fileURLToPath(new URL('../../../tools/kiem-web-shell-test.mjs', import.meta.url));

test('a failing file: its full TAP is saved under the OS temp dir and the path printed; a passing file is left out', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'kwst-fx-'));
  try {
    writeFileSync(path.join(dir, 'a-ok.test.mjs'), "import { test } from 'node:test'; test('fine', () => {});\n");
    writeFileSync(path.join(dir, 'b-hong.test.mjs'), "import { test } from 'node:test'; import assert from 'node:assert/strict';\ntest('breaks', () => { assert.equal(1, 2, 'BOOM-detail-l391'); });\n");
    const env = { ...process.env, TEST_DATABASE_URL: 'postgres://unused' }; delete env.NODE_TEST_CONTEXT;
    const r = spawnSync(process.execPath, [TOOL, '--mau', `${dir.replace(/\\/g, '/')}/*.test.mjs`], { encoding: 'utf8', env });
    assert.equal(r.status, 1, r.stdout + r.stderr);
    const m = /TAP đầy đủ của tệp hỏng: (.+\.tap)/.exec(r.stdout);
    assert.ok(m, `prints the path: ${r.stdout}`);
    const f = m[1].trim();
    assert.ok(existsSync(f), f);
    assert.ok(path.resolve(f).startsWith(path.resolve(tmpdir())), `under the OS temp dir: ${f}`);
    const tap = readFileSync(f, 'utf8');
    assert.match(tap, /BOOM-detail-l391/);
    assert.match(tap, /b-hong\.test\.mjs/);
    assert.doesNotMatch(tap, /a-ok\.test\.mjs/);
    // [2027-01-01 12:30 AM Johnny Chu - Chu Hoàng Anh] OB-L4 L-391 — the whole output is kept next to it (a file that dies with no failing case has no detail in its block)
    const full = readFileSync(path.join(path.dirname(f), 'day-du.tap'), 'utf8');
    assert.match(full, /a-ok\.test\.mjs|fine/);
    assert.match(r.stdout, /toàn bộ đầu ra: .+day-du\.tap/);
    rmSync(path.dirname(f), { recursive: true, force: true });
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('khoiHong keeps only the blocks of failing top-level files, whole', async () => {
  const { khoiHong } = await import(new URL('../../../tools/kiem-web-shell-test.mjs', import.meta.url).href);
  const tap = ['TAP version 13', '# Subtest: a.test.mjs', '    ok 1 - x', 'ok 1 - a.test.mjs', '  ---', '  duration_ms: 1', '  ...',
    '# Subtest: b.test.mjs', '    # Subtest: y', '    not ok 1 - y', '      ---', '      error: |-', '        WHY', '      ...', 'not ok 2 - b.test.mjs', '  ---', '  duration_ms: 2', '  ...', '1..2', '# fail 1'].join('\n');
  const k = khoiHong(tap);
  assert.equal(k.length, 1);
  assert.match(k[0], /^# Subtest: b\.test\.mjs/);
  assert.match(k[0], /WHY/);
  assert.match(k[0], /not ok 2 - b\.test\.mjs\n {2}---\n {2}duration_ms: 2\n {2}\.\.\.$/);
});
