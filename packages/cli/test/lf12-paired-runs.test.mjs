// [2026-12-30 07:03 PM Johnny Chu - Chu Hoàng Anh] OB-L3 LF-12 — the paired-run record docs/receipts/external/lf12-record-payment-once/ must stay what it claims:
//   every output hashes to its run.json; what each run was given is exactly TASK-A/B + the v0.9.18 README (+ the v0.9.18 catalog for arm B); each arm B
//   receipt passes silk-ref at v0.9.18 with the "not a different person" label; SUMMARY.json is recomputed from the runs; the statement keeps the
//   label, the "failure loop not shown" line and the probe note that the operator's reference fails H11; the private harness is named only by sha256.
//   Missing v0.9.18 tag ⇒ FAIL with the fetch command.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const S = await import(new URL('../../../tools/silk-ref.mjs', import.meta.url).href);
const PIN = path.join(ROOT, 'docs/receipts/external/lf12-record-payment-once');
const AT = 'v0.9.18';
const LABEL = 'context-free agent, not a different person';
const sha = (b) => createHash('sha256').update(b).digest('hex');
const read = (p) => readFileSync(path.join(PIN, p));
const hasTag = spawnSync('git', ['-C', ROOT, 'cat-file', '-e', `${AT}^{commit}`]).status === 0;
const atTag = (p) => execFileSync('git', ['-C', ROOT, 'show', `${AT}:${p}`], { maxBuffer: 1 << 26 });
const RUNS = ['A', 'B'].flatMap((a) => [1, 2, 3, 4, 5].map((i) => `${a}${i}`));
const run = (id) => JSON.parse(read(`runs/${id}/run.json`).toString('utf8'));

test('LF-12: tag v0.9.18 is present (the catalog and README the runs were given)', () => {
  assert.ok(hasTag, `tag ${AT} missing — run: git fetch origin tag ${AT}`);
});

test('LF-12: every output hashes to its run.json; every run got exactly its task, the v0.9.18 README and (arm B) the v0.9.18 catalog', { skip: !hasTag }, () => {
  const readme = sha(atTag('README.md')); const index = sha(atTag('docs/silk/index.json'));
  for (const id of RUNS) {
    const r = run(id); const arm = id[0];
    assert.equal(r.arm, arm, id);
    for (const [f, h] of Object.entries(r.files)) assert.equal(sha(read(`runs/${id}/${f}`)), h, `${id}/${f}`);
    for (const f of ['payments.mjs', 'payments.test.mjs', 'TASK.md']) assert.ok(r.files[f], `${id} keeps ${f}`);
    assert.equal(r.given['TASK.md'], sha(read(`harness/TASK-${arm}.md`)), `${id} task`);
    assert.equal(r.given['README.md'], readme, `${id} README is v0.9.18`);
    if (arm === 'B') assert.equal(r.given['silk-index.json'], index, `${id} catalog is v0.9.18`);
    else assert.equal(r.given['silk-index.json'], undefined, `${id} (arm A) got no catalog`);
    const L = read(`runs/${id}/TRANSCRIPT.jsonl`).toString('utf8').trim().split('\n').map((l) => JSON.parse(l));
    assert.equal(L[0].type, 'system'); assert.equal(L[0].subtype, 'init');
    assert.equal(L.findLast((l) => l.type === 'result')?.num_turns, r.agent.turns, `${id} turns from its transcript`);
  }
});

test('LF-12: each arm B receipt passes silk-ref at v0.9.18 and carries the label', { skip: !hasTag }, () => {
  const src = S.gitSource(ROOT, AT); const index = src.index();
  for (const id of RUNS.filter((x) => x[0] === 'B')) {
    const dir = path.join(PIN, 'runs', id);
    const r = S.checkPinned(dir, index, src.readFile, AT);
    assert.ok(r.ok, `${id}: ${r.code}`);
    const s = JSON.parse(readFileSync(path.join(dir, 'SOURCE.json'), 'utf8'));
    assert.equal(s.independentAgent, LABEL); assert.equal(s.coreRef, AT);
    assert.ok(JSON.parse(read(`runs/${id}/receipt.json`)).reused_assets.some((a) => a.includes(':trust.idempotency@')), `${id} reused trust.idempotency`);
  }
  for (const id of RUNS.filter((x) => x[0] === 'A')) assert.ok(!existsSync(path.join(PIN, 'runs', id, 'SOURCE.json')), `${id}: arm A has no Silk pin`);
});

test('LF-12: SUMMARY.json is recomputed from the runs; the statement says only what the runs show', () => {
  const sum = JSON.parse(read('SUMMARY.json').toString('utf8'));
  const med = (a) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
  const tok = (r) => { const u = r.agent.usage; return u.input_tokens + u.output_tokens + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0); };
  for (const arm of ['A', 'B']) {
    const rs = RUNS.filter((x) => x[0] === arm).map(run); const a = sum.arms[arm];
    assert.equal(a.runs, 5); assert.equal(a.hiddenAllPass, rs.filter((r) => r.hidden.all && r.hidden.total === 10).length);
    assert.equal(a.medianTurns, med(rs.map((r) => r.agent.turns)));
    assert.equal(a.medianMinutes, +med(rs.map((r) => r.wallMs / 60000)).toFixed(2));
    assert.equal(a.medianTotalTokens, med(rs.map(tok)));
    assert.equal(a.totalUsd, +rs.reduce((s, r) => s + r.agent.costUsd, 0).toFixed(4));
  }
  assert.equal(sum.independentAgent, LABEL);
  assert.equal(sum.failureLoop, 'not shown: the baseline had no failures');
  for (const h of Object.values(sum.privateHarness.sha256)) assert.match(h, /^[0-9a-f]{64}$/);
  for (const f of ['hidden.test.mjs', 'probe-h11.test.mjs']) assert.ok(!existsSync(path.join(PIN, 'harness', f)), `${f} stays private`);
  const readme = read('README.md').toString('utf8');
  for (const m of ['an AI agent with no context, not a different person', 'Not shown: the baseline had no failures', "The operator's own reference implementation fails H11", '~/.claude/CLAUDE.md', 'outside the score']) assert.ok(readme.includes(m), `README says: ${m}`);
});

// [2026-12-30 10:06 PM Johnny Chu - Chu Hoàng Anh] OB-L3 LF-12 round 2 (owner 2026-12-30, option b) — the round-2 record says the task changed after the first
//   baseline, carries the owner decision and the frozen private hashes, and its arm A numbers are recomputed from the 5 runs; no arm B, no Silk draft.
test('LF-12 round 2: task changed after the first baseline; decision, frozen hashes, 5 arm A runs recomputed', { skip: !hasTag }, () => {
  const R2 = (p) => read(`round-2/${p}`);
  const sum = JSON.parse(R2('SUMMARY.json').toString('utf8'));
  assert.equal(sum.taskChangedAfterFirstBaseline, true);
  assert.deepEqual([sum.decision.by, sum.decision.date, sum.decision.source], ['owner', '2026-12-30', 'decision']);
  assert.equal(sum.independentAgent, LABEL);
  for (const h of Object.values(sum.privateHarness.sha256)) assert.match(h, /^[0-9a-f]{64}$/);
  assert.ok(!existsSync(path.join(PIN, 'round-2/harness/hidden.test.mjs')), 'the hidden test stays private');
  const readme = sha(atTag('README.md')); const task = sha(R2('harness/TASK-A.md'));
  const rs = [1, 2, 3, 4, 5].map((i) => {
    const r = JSON.parse(R2(`runs/A${i}/run.json`).toString('utf8'));
    assert.equal(r.given['TASK.md'], task); assert.equal(r.given['README.md'], readme); assert.equal(r.given['silk-index.json'], undefined);
    for (const [f, h] of Object.entries(r.files)) assert.equal(sha(R2(`runs/A${i}/${f}`)), h, `A${i}/${f}`);
    assert.deepEqual(Object.keys(r.hidden.cases).sort(), Array.from({ length: 12 }, (_, k) => `H${k + 1}`).sort());
    return r;
  });
  const med = (a) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
  const a = sum.arms.A;
  assert.equal(a.runs, 5); assert.equal(a.hiddenAllPass, rs.filter((r) => r.hidden.all && r.hidden.total === 12).length);
  assert.equal(a.medianTurns, med(rs.map((r) => r.agent.turns)));
  assert.equal(a.totalUsd, +rs.reduce((s, r) => s + r.agent.costUsd, 0).toFixed(4));
  assert.equal(sum.arms.B, undefined, 'arm B was not run');
  const text = R2('README.md').toString('utf8');
  for (const m of ['The task was changed after the first baseline', 'owner / 2026-12-30 / source=decision', 'not a different person', 'Arm A had no failures again', 'Arm B was not run']) assert.ok(text.includes(m), `README says: ${m}`);
});
