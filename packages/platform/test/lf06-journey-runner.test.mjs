// [2026-12-30 06:19 PM Johnny Chu - Chu Hoàng Anh] OB-L2 LF-06 runner — tools/journey-run.mjs turns a consumer's step report into a journey-evidence@1
//   record. It never writes PASS on a step it cannot show: a step with no checks or a check that is not true becomes fail, a missing step is
//   blocked, an unknown status is refused, a negative step must show the refusal. A failed (not blocked) negative step keeps the record FAIL, not
//   NOT_RUN. The consumer script uses Node built-ins only (it runs where no repository and no core checkout exist). Records committed under
//   docs/receipts/journeys/ are valid or honestly failed, and match the board.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const J = await import('../../../tools/journey-evidence.mjs');
const R = await import('../../../tools/journey-run.mjs');
const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const defs = JSON.parse(readFileSync(path.join(ROOT, J.FILES.defs), 'utf8'));
const D = 'c'.repeat(64);
const j07 = defs.journeys.find((x) => x.id === 'J07');
const out = (steps) => ({ steps, release: { publishedAt: '2026-12-30T01:36:58Z', assets: [{ name: 'x.tgz', sha256: D, releaseDigest: D }] } });
const pass = (id, extra = {}) => ({ id, status: 'pass', checks: { ok: true }, ...extra });
const build = (steps) => R.buildRecord({ defs, journeyId: 'J07', out: out(steps), source: { commit: 'd'.repeat(40), dirty: false }, consumer: { mode: 'container', outsideRepo: true, coreCheckout: false }, machine: { os: 'Linux', node: 'v24', postgres: '16' } });

test('runner: a fully shown journey is a valid PASS record', () => {
  const rec = build(j07.steps.map((s) => pass(s.id, s.negative ? { refused: true } : {})));
  assert.deepEqual(J.checkRecord(rec, defs), []);
  assert.equal(rec.result, 'pass');
  assert.equal(J.journeyStatus(defs, [rec]).J07.status, 'PASS');
});

test('runner: never PASS on a step it cannot show', () => {
  const noChecks = build(j07.steps.map((s) => ({ id: s.id, status: 'pass', refused: true })));
  assert.ok(noChecks.steps.every((s) => s.status === 'fail'), 'pass with no checks becomes fail');
  const falseCheck = build(j07.steps.map((s) => ({ ...pass(s.id, { refused: true }), checks: { ok: true, other: false } })));
  assert.ok(falseCheck.steps.every((s) => s.status === 'fail'));
  const missing = build(j07.steps.slice(0, 2).map((s) => pass(s.id)));
  assert.deepEqual(missing.steps.slice(2).map((s) => s.status), ['blocked', 'blocked']);
  const notRefused = build(j07.steps.map((s) => pass(s.id)));
  assert.equal(notRefused.steps.find((s) => s.id === 'wrong-digest-refused').status, 'fail', 'a negative step must show the refusal');
  assert.throws(() => build([{ id: 'retrieve', status: 'maybe', checks: { ok: true } }]), /not pass \| fail \| blocked \| skip/);
  for (const r of [noChecks, falseCheck, missing, notRefused]) { assert.equal(r.result, 'fail'); assert.notEqual(J.journeyStatus(defs, [r]).J07.status, 'PASS'); }
});

// [2026-12-31 03:46 AM Johnny Chu - Chu Hoàng Anh] OB-L3 J05-SECRET — a step waiting on an owner decision is skip: it needs a reason, carries no check, and the record never passes
test('runner: skip needs a reason, carries no check and never passes', () => {
  assert.throws(() => build([{ id: 'retrieve', status: 'skip' }]), /a skip needs a reason/);
  assert.throws(() => build([{ id: 'retrieve', status: 'skip', detail: 'waits', checks: { ok: true } }]), /a skip needs a reason and carries no check/);
  const rec = build(j07.steps.map((s) => (s.id === 'use' ? { id: 'use', status: 'skip', detail: 'skipped: waits on the owner' } : pass(s.id, { refused: true }))));
  assert.equal(rec.steps.find((s) => s.id === 'use').status, 'skip');
  assert.equal(rec.result, 'fail');
  assert.notEqual(J.journeyStatus(defs, [rec]).J07.status, 'PASS');
});

test('runner: an honest failure stays FAIL (a failed or blocked negative step does not turn it into NOT_RUN)', () => {
  const rec = build([pass('retrieve'), { id: 'verify-digest', status: 'fail', checks: { digestMatches: false }, detail: 'x' }, { id: 'use', status: 'blocked' }, { id: 'wrong-digest-refused', status: 'blocked' }]);
  assert.deepEqual(J.checkRecord(rec, defs).filter((b) => !b.startsWith('step ')), []);
  assert.equal(J.journeyStatus(defs, [rec]).J07.status, 'FAIL');
});

test('consumer script: Node built-ins only, nothing from the repository', () => {
  const src = readFileSync(path.join(ROOT, 'tools/journey-consumer.mjs'), 'utf8');
  const imports = [...src.matchAll(/^import .* from '([^']+)';$/gm)].map((m) => m[1]);
  assert.ok(imports.length > 0 && imports.every((m) => m.startsWith('node:')), imports.join(', '));
});

test('committed journey records: valid or honestly failed, one per journey, and the board reads them', () => {
  const dir = path.join(ROOT, J.FILES.records);
  const files = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.json')) : [];
  const { records, unreadable } = J.loadRecords(ROOT);
  assert.deepEqual(unreadable, []);
  assert.equal(records.length, files.length);
  for (const r of records) {
    const bad = J.checkRecord(r, defs);
    assert.ok(bad.every((b) => b.startsWith('step ')), `${r.id}: ${bad.join('; ')}`);
    assert.equal(r.result, bad.length ? 'fail' : 'pass', r.id);
    assert.equal(r.consumer.mode, 'container'); assert.equal(r.source.dirty, false);
    for (const s of r.steps) if (s.status === 'pass') assert.ok(Object.keys(s.checks ?? {}).length && Object.values(s.checks).every((v) => v === true), `${r.id} ${s.id}`);
  }
  const status = J.journeyStatus(defs, records);
  const board = JSON.parse(readFileSync(path.join(ROOT, 'docs/backend-maturity/SCOREBOARD.json'), 'utf8'));
  for (const r of records) assert.ok(JSON.stringify(board).includes(`"${r.journey}"`), `${r.journey} on the board`);
  for (const [id, s] of Object.entries(status)) if (records.some((r) => r.journey === id)) assert.notEqual(s.status, 'NOT_RUN', id);
});

// [2026-12-30 11:38 PM Johnny Chu - Chu Hoàng Anh] OB-L3 J02/J05/J06 — the consumer serves J02, J05 and J06 and reports every step journeys.json defines for them
//   (a step it never reports becomes "blocked" in the record, so a missing one could not pass silently, but it would hide what was tried)
// [2026-12-31 01:40 AM Johnny Chu - Chu Hoàng Anh] OB-L3 J08 — J08 too (backup, restore, a foreign backup refused)
test('consumer serves J02, J03, J05, J06, J08 with every defined step', () => {
  const src = readFileSync(path.join(ROOT, 'tools/journey-consumer.mjs'), 'utf8');
  for (const id of ['J02', 'J03', 'J05', 'J06', 'J08']) { // [2026-12-31 12:05 AM Johnny Chu - Chu Hoàng Anh] OB-L3 J03 — J03 too
    assert.match(src, new RegExp(`${id}: j${id.slice(1)}\\b`), `${id} in the run map`);
    const body = src.slice(src.indexOf(`async function j${id.slice(1)}(J)`));
    const fn = body.slice(0, body.indexOf('\n}\n'));
    // [2026-12-31 03:46 AM Johnny Chu - Chu Hoàng Anh] OB-L3 J05-SECRET — a step the consumer skips on purpose (with a reason) is served too
    for (const s of defs.journeys.find((x) => x.id === id).steps) assert.ok(fn.includes(`J.step('${s.id}'`) || fn.includes(`J.skip('${s.id}'`), `${id} step ${s.id}`);
  }
});

// [2026-12-31 01:48 AM Johnny Chu - Chu Hoàng Anh] OB-L3 JOURNEY-LOCAL (OB-L0) — `journey-run --local` packs the working tree and runs the journeys on it, as an early
//   warning for the next release. Its reports must never count: the marker `local` sits inside every report, journey-evidence refuses any report that
//   carries it (even one that is otherwise perfect), --check fails when one lands in docs/receipts, and the runner never writes a local report there.
test('local: a report built with --local carries the marker and is refused as evidence even when every step passed', () => {
  const steps = j07.steps.map((s) => pass(s.id, s.negative ? { refused: true } : {}));
  const local = { commit: 'e'.repeat(40), dirty: true, version: '0.9.18' };
  const rec = R.buildRecord({ defs, journeyId: 'J07', out: out(steps), source: { commit: 'd'.repeat(40), dirty: false }, consumer: { mode: 'container', outsideRepo: true, coreCheckout: false }, machine: { os: 'Linux', node: 'v24', postgres: '16' }, local });
  assert.deepEqual(rec.local, local, 'the marker is inside the report');
  assert.equal(rec.artifact.source, 'local-pack');
  const bad = J.checkRecord(rec, defs);
  assert.ok(bad.length > 0 && /local/.test(bad[0]), bad.join('; '));
  assert.notEqual(J.journeyStatus(defs, [rec]).J07.status, 'PASS');
  // the marker alone is enough: a published-release record with `local` added is refused too
  const pub = build(steps); assert.deepEqual(J.checkRecord(pub, defs), []);
  assert.match(J.checkRecord({ ...pub, local }, defs)[0], /local/);
  assert.deepEqual(J.localReports([{ id: 'a.json', ...pub }, { id: 'b.json', ...pub, local }]), ['b.json']);
});

test('local: the runner never writes a local report under docs/receipts', () => {
  assert.throws(() => R.localOutDir(path.join(ROOT, 'docs', 'receipts', 'journeys')), /docs[\\/]receipts/);
  assert.throws(() => R.localOutDir(path.join(ROOT, 'docs', 'receipts')), /docs[\\/]receipts/);
  const d = R.localOutDir(undefined);
  assert.ok(!path.resolve(d).startsWith(path.resolve(ROOT, 'docs', 'receipts')), d);
  for (const f of readdirSync(path.join(ROOT, J.FILES.records)).filter((x) => x.endsWith('.json'))) assert.equal(JSON.parse(readFileSync(path.join(ROOT, J.FILES.records, f), 'utf8')).local, undefined, `${f} is a local report`);
});
