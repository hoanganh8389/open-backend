// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-31 06:07 PM Johnny Chu - Chu Hoàng Anh] OB-L2 LEAN-VS-BASE (owner: block a PR that CREATES more findings; old debt in touched files is paid gradually) —
//   `kiem-lean-code --changed <base>` compares each touched file with the same file at the merge-base, not only with the ledger:
//   old debt the PR did not change ⇒ PASS; a new finding ⇒ FAIL; an old finding made worse ⇒ FAIL; a finding paid ⇒ PASS and reported; base not found ⇒ not PASS.
//   Real tool (BIZCITY_PLATFORM_DIR) + real analyzers (tools/lean-code/node_modules) on a throwaway git repo.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const TOOL = path.join(ROOT, 'tools', 'kiem-lean-code.mjs');
const NM = path.join(ROOT, 'tools', 'lean-code', 'node_modules');
const PLATFORM = process.env.BIZCITY_PLATFORM_DIR;
const missing = !PLATFORM || !existsSync(path.join(PLATFORM, 'tools', 'code-quality-check.mjs')) ? 'BIZCITY_PLATFORM_DIR is not set'
  : !existsSync(path.join(NM, 'eslint')) ? 'tools/lean-code is not installed (npm ci there)' : false;

const ifs = (n) => Array.from({ length: n }, (_, i) => `  if (a === ${i}) return ${i};`).join('\n');
const OLD = `export function old(a: number): number {\n${ifs(11)}\n  return -1;\n}\n`; // complexity 12 > 10, not in the ledger
const git = (cwd, ...args) => {
  const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8' });
  assert.equal(r.status, 0, `git ${args.join(' ')}: ${r.stderr}`);
  return r.stdout.trim();
};

/** A repo whose base commit has OLD in packages/x/src/a.ts (plus `extra` files beside it); `change` edits a.ts on a branch; returns the tool's run. */
function ca(change, base = 'main', extra = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), 'lean-vs-base-'));
  const link = path.join(dir, 'tools', 'lean-code', 'node_modules');
  try {
    mkdirSync(path.join(dir, 'packages', 'x', 'src'), { recursive: true });
    mkdirSync(path.dirname(link), { recursive: true });
    cpSync(path.join(ROOT, 'bizcity.code-quality.json'), path.join(dir, 'bizcity.code-quality.json'));
    cpSync(path.join(ROOT, 'tools', 'lean-code', 'no.json'), path.join(dir, 'tools', 'lean-code', 'no.json'));
    cpSync(path.join(ROOT, 'tsconfig.base.json'), path.join(dir, 'tsconfig.base.json'));
    writeFileSync(path.join(dir, '.gitignore'), 'node_modules\n');
    writeFileSync(path.join(dir, 'packages', 'x', 'src', 'a.ts'), OLD);
    for (const [name, body] of Object.entries(extra)) writeFileSync(path.join(dir, 'packages', 'x', 'src', name), body);
    git(dir, 'init', '-q', '-b', 'main'); git(dir, 'add', '-A'); git(dir, 'commit', '-qm', 'base');
    symlinkSync(NM, link, 'junction');
    git(dir, 'checkout', '-qb', 'pr');
    const f = path.join(dir, 'packages', 'x', 'src', 'a.ts');
    writeFileSync(f, change(readFileSync(f, 'utf8')));
    git(dir, 'commit', '-qam', 'pr');
    const r = spawnSync(process.execPath, [TOOL, '--repo', dir, '--changed', base], { encoding: 'utf8', env: { ...process.env, BIZCITY_PLATFORM_DIR: PLATFORM } });
    return { status: r.status, out: `${r.stdout}${r.stderr}` };
  } finally {
    if (existsSync(link)) unlinkSync(link); // the junction first: never delete through it
    rmSync(dir, { recursive: true, force: true });
  }
}

test('LEAN-VS-BASE: touching a file with old debt and adding none ⇒ PASS (old debt reported, not blocked)', { skip: missing }, () => {
  const r = ca((s) => `// a comment\n${s}`);
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /ĐẠT/);
  assert.doesNotMatch(r.out, /KHÔNG ĐẠT/);
  assert.match(r.out, /như ở gốc 1/, r.out);
});

test('LEAN-VS-BASE: a new finding ⇒ FAIL', { skip: missing }, () => {
  const r = ca((s) => `${s}\nexport function fresh(a: number): number {\n${ifs(11)}\n  return -2;\n}\n`);
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /nợ mới eslint:complexity packages\/x\/src\/a\.ts/);
  assert.match(r.out, /KHÔNG ĐẠT/);
});

test('LEAN-VS-BASE: an old finding made worse ⇒ FAIL', { skip: missing }, () => {
  const r = ca((s) => s.replace('  return -1;', `  if (a === 100) return 100;\n  if (a === 101) return 101;\n  return -1;`));
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /nợ tăng eslint:complexity packages\/x\/src\/a\.ts:\d+ 12 → 14/);
  assert.match(r.out, /KHÔNG ĐẠT/);
});

test('LEAN-VS-BASE: a finding paid ⇒ PASS, reported as paid', { skip: missing }, () => {
  const r = ca(() => 'export function old(a: number): number {\n  return a;\n}\n', 'main', { 'keep.ts': BLOCK }); // jscpd writes no report when every file is a few lines long (BLOCKED, never PASS)
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /trả so với gốc 1/, r.out);
  assert.doesNotMatch(r.out, /KHÔNG ĐẠT/);
});

test('LEAN-VS-BASE: base that cannot be resolved ⇒ not PASS (exit 2, never ĐẠT)', { skip: missing }, () => {
  const r = ca((s) => `// a comment\n${s}`, 'no-such-ref-lean');
  assert.equal(r.status, 2, r.out);
  assert.doesNotMatch(r.out, /— ĐẠT/);
  assert.match(r.out, /không xác định được gốc/);
});

// [2027-01-01 10:57 AM Johnny Chu - Chu Hoàng Anh] LEAN-AUDIT SW-3 — clones and import cycles: a new one blocks, one that was already at the base does not.
const BLOCK = `export function sum(rows: { n: number; tag: string }[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const row of rows) {
    const key = row.tag.trim().toLowerCase();
    const before = out[key] ?? 0;
    out[key] = before + row.n * 2 + key.length;
  }
  const names = Object.keys(out).sort((x, y) => x.localeCompare(y));
  return Object.fromEntries(names.map((name) => [name, out[name] ?? 0]));
}
`;

test('LEAN-CROSS: a new copy of a block from another file ⇒ FAIL, naming both files', { skip: missing }, () => {
  const r = ca((s) => `${s}\n${BLOCK}`, 'main', { 'b.ts': BLOCK });
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /nợ mới jscpd:clone packages\/x\/src\/a\.ts ~ packages\/x\/src\/b\.ts/);
});

test('LEAN-CROSS: touching a file whose clone and import cycle were already at the base ⇒ PASS', { skip: missing }, () => {
  const base = { 'a.ts': `import { back } from './b';\n${OLD}\n${BLOCK}\nexport const front = (): number => back();\n`, 'b.ts': "import { front } from './a';\nexport const back = (): number => 1;\nexport const again = (): number => front();\n", 'c.ts': BLOCK };
  const r = ca((s) => `// a comment\n${s}`, 'main', base);
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /như ở gốc jscpd:clone/, r.out);
  assert.match(r.out, /như ở gốc depcruise:no-circular/, r.out);
});

test('LEAN-CROSS: a new import cycle ⇒ FAIL', { skip: missing }, () => {
  const r = ca((s) => `import { back } from './b';\n${s}\nexport const front = (): number => back();\n`, 'main', { 'b.ts': "import { front } from './a';\nexport const back = (): number => 1;\nexport const again = (): number => front();\n" });
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /nợ mới depcruise:no-circular packages\/x\/src\/a\.ts -> packages\/x\/src\/b\.ts/);
});
