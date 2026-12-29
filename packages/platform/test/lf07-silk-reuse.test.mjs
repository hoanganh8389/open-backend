// [2026-12-29 09:50 PM Johnny Chu - Chu Hoàng Anh] OB-L3 LF-07 — the Lean sample tests reuse Trust Silks of the core, and the reuse is recorded.
//   docs/receipts/LF-07-lean-silk-reuse.json (bizcity_capability_learning@1, no new schema) lists each reused Silk as `<repo>:<id>@<version>#sha256:<digest>`;
//   tools/silk-ref.mjs checks every reference fail-closed against docs/silk/index.json at HEAD (a Silk changed since ⇒ digest mismatch ⇒ this test is red until
//   the reuse is reviewed again). Each reused Silk rule is tied to a sample test that exists by name and carries the Silk id + rule next to its assertions.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const TOOL = path.join(ROOT, 'tools/silk-ref.mjs');
const RECEIPT = path.join(ROOT, 'docs/receipts/LF-07-lean-silk-reuse.json');
const silkRef = (...args) => spawnSync(process.execPath, [TOOL, ...args], { cwd: ROOT, encoding: 'utf8' });

/** Reused Silk rule → the sample test that asserts it (file + test name prefix) and the oracle it asserts. */
const USES = [
  { silk: 'trust.authorization', rule: 'R01', file: 'lean09-runtime-denial.test.mjs', test: 'LEAN-09 collection + REST', oracle: /count\('SELECT count\(\*\) n FROM lean_note[\s\S]*archived_at, null/ },
  { silk: 'trust.effect-uniqueness', rule: 'R01', file: 'lf10-m3-journey.test.mjs', test: 'LF-10 M3: tạo ghi chú', oracle: /gửi lặp cùng khoá trả cùng bản ghi[\s\S]*một thông báo, không lặp/ },
  { silk: 'trust.idempotency', rule: 'R01', file: 'lf10-m3-journey.test.mjs', test: 'LF-10 M3: tạo ghi chú', oracle: /\[\['done', 2\]\][\s\S]*một sự kiện digested/ },
];

test('LF-07: the receipt passes silk-ref fail-closed, and lists exactly the Silks the samples reuse', () => {
  const r = silkRef('receipt', RECEIPT, '--json');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const out = JSON.parse(r.stdout);
  const ids = out.results.map((x) => /:([a-z0-9.-]+)@/.exec(x.ref)[1]).sort();
  assert.deepEqual(ids, [...new Set(USES.map((u) => u.silk))].sort(), 'receipt Silks = Silks tied to a sample test');
  assert.ok(out.results.every((x) => x.ok));
});

test('LF-07: each reused Silk rule is asserted by a sample test that exists, names the Silk next to it and checks the rule\'s oracle', () => {
  for (const u of USES) {
    const src = readFileSync(new URL(`./${u.file}`, import.meta.url), 'utf8');
    const at = src.indexOf(`test('${u.test}`);
    assert.ok(at > 0, `${u.file}: no test "${u.test}"`);
    assert.ok(src.includes(`Silk ${u.silk} ${u.rule}`), `${u.file}: does not name "Silk ${u.silk} ${u.rule}"`);
    const body = src.slice(at, src.indexOf("\ntest('", at + 1) > 0 ? src.indexOf("\ntest('", at + 1) : undefined);
    assert.match(body, u.oracle, `${u.file} "${u.test}": the ${u.silk} ${u.rule} oracle is not asserted`);
    assert.match(src, /csdlMoi\(/, `${u.file} must run on real PostgreSQL`);
  }
});

test('LF-07: a tampered or unknown Silk reference in the receipt is refused', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'lf07-'));
  try {
    const base = JSON.parse(readFileSync(RECEIPT, 'utf8'));
    const bad = structuredClone(base);
    bad.capability_learning.reused_assets[0] = bad.capability_learning.reused_assets[0].replace(/#sha256:[0-9a-f]{4}/, '#sha256:0000');
    writeFileSync(path.join(dir, 'bad.json'), JSON.stringify(bad));
    assert.equal(silkRef('receipt', path.join(dir, 'bad.json')).status, 1, 'digest changed ⇒ refused');
    const unknown = structuredClone(base);
    unknown.capability_learning.reused_assets[1] = 'hoanganh8389/open-silk:trust.khong-co@0.1.0#sha256:' + '0'.repeat(64);
    writeFileSync(path.join(dir, 'unknown.json'), JSON.stringify(unknown));
    assert.equal(silkRef('receipt', path.join(dir, 'unknown.json')).status, 1, 'unknown Silk ⇒ refused');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
