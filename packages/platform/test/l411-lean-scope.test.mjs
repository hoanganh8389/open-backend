// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2027-01-01 09:59 PM Johnny Chu - Chu Hoàng Anh] OB-L2 L-411 (OB-L0 giao) — `kiem-lean-code --changed` printed "chỉ 0 tệp đổi … — ĐẠT" when
//   the PR changed files but none inside the policy scope (bizcity.code-quality.json: packages/*/src; tools/ and tests are outside), so a
//   tools-only PR looked checked while nothing was scanned. The report now says how many files changed, how many are in scope, which are
//   outside, and a status that is not a pass (NOT_IN_SCOPE). Scope and blocking are unchanged: exit code 0 as before (owner's call).
//   Real tool (BIZCITY_PLATFORM_DIR) + real analyzers (tools/lean-code/node_modules) on a throwaway git repo, like lean-vs-base.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const TOOL = path.join(ROOT, 'tools', 'kiem-lean-code.mjs');
const NM = path.join(ROOT, 'tools', 'lean-code', 'node_modules');
const PLATFORM = process.env.BIZCITY_PLATFORM_DIR;
const missing = !PLATFORM || !existsSync(path.join(PLATFORM, 'tools', 'code-quality-check.mjs')) ? 'BIZCITY_PLATFORM_DIR is not set'
  : !existsSync(path.join(NM, 'eslint')) ? 'tools/lean-code is not installed (npm ci there)' : false;

// a small but real module (a one-line file leaves jscpd with no report, which the gate treats as an analyzer error)
const BODY = (n) => `export function ${n}(x: number): number {\n  if (x > 10) return x - 10;\n  if (x < 0) return -x;\n  return x * 2;\n}\n\nexport const ${n}Name = '${n}';\n`;

const git = (cwd, ...args) => {
  const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8' });
  assert.equal(r.status, 0, `git ${args.join(' ')}: ${r.stderr}`);
  return r.stdout.trim();
};

/** A repo with packages/x/src/a.ts; the PR branch writes `files` (path ⇒ body); returns the tool's run with --json. */
function ca(files) {
  const dir = mkdtempSync(path.join(tmpdir(), 'l411-'));
  const link = path.join(dir, 'tools', 'lean-code', 'node_modules');
  try {
    mkdirSync(path.join(dir, 'packages', 'x', 'src'), { recursive: true });
    mkdirSync(path.dirname(link), { recursive: true });
    cpSync(path.join(ROOT, 'bizcity.code-quality.json'), path.join(dir, 'bizcity.code-quality.json'));
    cpSync(path.join(ROOT, 'tools', 'lean-code', 'no.json'), path.join(dir, 'tools', 'lean-code', 'no.json'));
    cpSync(path.join(ROOT, 'tsconfig.base.json'), path.join(dir, 'tsconfig.base.json'));
    writeFileSync(path.join(dir, '.gitignore'), 'node_modules\n');
    writeFileSync(path.join(dir, 'packages', 'x', 'src', 'a.ts'), BODY('a'));
    git(dir, 'init', '-q', '-b', 'main'); git(dir, 'add', '-A'); git(dir, 'commit', '-qm', 'base');
    symlinkSync(NM, link, 'junction');
    git(dir, 'checkout', '-qb', 'pr');
    for (const [p, body] of Object.entries(files)) { mkdirSync(path.dirname(path.join(dir, p)), { recursive: true }); writeFileSync(path.join(dir, p), body); }
    git(dir, 'add', '-A'); git(dir, 'commit', '-qm', 'pr');
    const r = spawnSync(process.execPath, [TOOL, '--repo', dir, '--changed', 'main', '--json'], { encoding: 'utf8', env: { ...process.env, BIZCITY_PLATFORM_DIR: PLATFORM } });
    const out = `${r.stdout}${r.stderr}`;
    const line = out.split(/\r?\n/).find((l) => l.startsWith('{"schema":"kiem-lean-code-changed@1"'));
    return { status: r.status, out, json: line ? JSON.parse(line) : null };
  } finally {
    if (existsSync(link)) unlinkSync(link); // the junction first: never delete through it
    rmSync(dir, { recursive: true, force: true });
  }
}

test('L-411: files changed, none in the policy scope ⇒ says so, status NOT_IN_SCOPE, not "ĐẠT"; exit code unchanged (0)', { skip: missing }, () => {
  const r = ca({ 'tools/x.mjs': 'export const x = 1;\n', 'packages/x/test/a.test.mjs': 'export {};\n' });
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /2 tệp đổi so với [0-9a-f]{8}, 0 trong phạm vi chính sách/, r.out);
  assert.match(r.out, /ngoài chính sách: packages\/x\/test\/a\.test\.mjs, tools\/x\.mjs/, r.out);
  const last = r.out.split(/\r?\n/).filter((l) => l.startsWith('kiem-lean-code:')).pop();
  assert.match(last, /NGOÀI PHẠM VI/, last);
  assert.doesNotMatch(last, /— ĐẠT$/, last);
  assert.deepEqual(r.json && { status: r.json.status, changed: r.json.changed, inScope: r.json.inScope, outsidePolicy: r.json.outsidePolicy },
    { status: 'NOT_IN_SCOPE', changed: 2, inScope: 0, outsidePolicy: ['packages/x/test/a.test.mjs', 'tools/x.mjs'] });
});

test('L-411: a file in scope ⇒ counted as in scope, ĐẠT as before, status PASS', { skip: missing }, () => {
  const r = ca({ 'packages/x/src/b.ts': BODY('b'), 'tools/x.mjs': 'export const x = 1;\n' });
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /2 tệp đổi so với [0-9a-f]{8}, 1 trong phạm vi chính sách/, r.out);
  const last = r.out.split(/\r?\n/).filter((l) => l.startsWith('kiem-lean-code:')).pop();
  assert.match(last, /— ĐẠT$/, last);
  assert.deepEqual(r.json && { status: r.json.status, changed: r.json.changed, inScope: r.json.inScope, outsidePolicy: r.json.outsidePolicy },
    { status: 'PASS', changed: 2, inScope: 1, outsidePolicy: ['tools/x.mjs'] });
});
