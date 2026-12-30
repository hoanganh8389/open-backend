// [2026-12-29 10:46 PM Johnny Chu - Chu Hoàng Anh] OB-L2-LEAN08 — LEAN-08 (owner 2026-12-29: C / A / A): an AI agent with NO CONTEXT (not a different person) reused a canonical Silk, with evidence.
//   The pin docs/receipts/external/lean08-stock-labels@88451e23/ must: hash to SOURCE.json byte for byte; carry a Silk reference that passes silk-ref
//   at SOURCE.coreRef (v0.9.17, the catalog the agent was given); keep the five parts (pinned receipt, prompt, transcript, the "given / not given /
//   still had" statement, and the failed first attempt); and the given README + catalog must be exactly v0.9.17's. A changed byte, a wrong digest,
//   a Silk outside the catalog, or a statement that drops the inherited-instructions line is refused. Missing v0.9.17 tag ⇒ FAIL with the fetch command.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const S = await import(new URL('../../../tools/silk-ref.mjs', import.meta.url).href);
const PIN = path.join(ROOT, 'docs/receipts/external/lean08-stock-labels@88451e23');
const sha = (b) => createHash('sha256').update(b).digest('hex');
const SRC = JSON.parse(readFileSync(path.join(PIN, 'SOURCE.json'), 'utf8'));
const hasTag = spawnSync('git', ['-C', ROOT, 'cat-file', '-e', `${SRC.coreRef}^{commit}`]).status === 0;
const copy = () => { const d = mkdtempSync(path.join(tmpdir(), 'lean08-pin-')); cpSync(PIN, d, { recursive: true }); return d; };
const LABEL = 'context-free agent, not a different person';
const MUST_SAY = ['AI agent with no context, not a different person', '~/.claude/CLAUDE.md', 'Read TASK.md in the current folder and do it.', 'Attempt 1'];

/** The LEAN-08 problems of a pin folder (empty = good). */
function lean08Problems(dir, at) {
  const out = []; const src = S.gitSource(ROOT, at); const index = src.index();
  const r = S.checkPinned(dir, index, src.readFile, at);
  if (!r.ok) out.push(`pin: ${r.code}`);
  const s = JSON.parse(readFileSync(path.join(dir, 'SOURCE.json'), 'utf8'));
  if (s.independentAgent !== LABEL) out.push('independentAgent label');
  for (const [f, h] of Object.entries(s.files ?? {})) { let b; try { b = readFileSync(path.join(dir, f)); } catch { out.push(`missing ${f}`); continue; } if (sha(b) !== h) out.push(`hash ${f}`); }
  for (const f of ['receipt.json', 'TASK.md', 'app/labels.mjs', 'app/labels.test.mjs']) if (!s.files?.[f]) out.push(`files lacks ${f}`);
  if (s.run?.prompt !== 'Read TASK.md in the current folder and do it.') out.push('prompt');
  let env = ''; try { env = readFileSync(path.join(dir, 'ENVIRONMENT.md'), 'utf8'); } catch { out.push('ENVIRONMENT.md missing'); }
  for (const m of MUST_SAY) if (!env.includes(m)) out.push(`ENVIRONMENT.md does not say: ${m}`);
  for (const t of ['TRANSCRIPT.jsonl', 'attempt-1/TRANSCRIPT.jsonl']) { try { const L = readFileSync(path.join(dir, t), 'utf8').trim().split('\n').map(JSON.parse); if (L[0]?.type !== 'init' || L.at(-1)?.type !== 'result') out.push(`${t}: init … result`); } catch { out.push(`${t} missing`); } }
  return out;
}

test('LEAN-08 pin: v0.9.17 present, given README + catalog are exactly v0.9.17, pin passes, five parts kept', () => {
  assert.ok(hasTag, `tag ${SRC.coreRef} missing: git fetch origin tag ${SRC.coreRef} --no-tags`);
  assert.deepEqual(lean08Problems(PIN, SRC.coreRef), []);
  assert.equal(SRC.coreRef, 'v0.9.17');
  assert.equal(sha(execFileSync('git', ['-C', ROOT, 'show', 'v0.9.17:README.md'])), SRC.given['README.md']);
  assert.equal(sha(execFileSync('git', ['-C', ROOT, 'show', 'v0.9.17:docs/silk/index.json'])), SRC.given['silk-index.json']);
  assert.equal(SRC.given['TASK.md'], SRC.files['TASK.md']);
  const rec = JSON.parse(readFileSync(path.join(PIN, 'receipt.json'), 'utf8'));
  assert.equal(rec.reused_assets.length, 1);
  assert.match(rec.reused_assets[0], /^hoanganh8389\/open-silk:platform\.i18n-locale-invariants@0\.1\.0#sha256:[0-9a-f]{64}$/);
  const a1 = JSON.parse(readFileSync(path.join(PIN, 'attempt-1/receipt.json'), 'utf8'));
  assert.deepEqual(a1.reused_assets, [], 'the failed first attempt is kept as it was');
});

test("LEAN-08 pin: the agent's own tests still pass", () => {
  const d = copy();
  const r = spawnSync(process.execPath, ['--test', path.join(d, 'app', 'labels.test.mjs')], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
});

test('LEAN-08 pin refuses: changed byte, wrong digest, Silk not in catalog, statement without the inherited line', { skip: !hasTag && 'tag missing (first test fails)' }, () => {
  const at = SRC.coreRef;
  { const d = copy(); const f = path.join(d, 'receipt.json'); writeFileSync(f, readFileSync(f, 'utf8').replace('rules_applied', 'rules_appliedX')); assert.ok(lean08Problems(d, at).includes('pin: PIN_HASH_MISMATCH')); }
  const resign = (d, mut) => { const f = path.join(d, 'receipt.json'); const j = JSON.parse(readFileSync(f, 'utf8')); mut(j); const b = Buffer.from(JSON.stringify(j, null, 2) + '\n'); writeFileSync(f, b); const s = JSON.parse(readFileSync(path.join(d, 'SOURCE.json'), 'utf8')); s.sha256 = sha(b); s.files['receipt.json'] = sha(b); writeFileSync(path.join(d, 'SOURCE.json'), JSON.stringify(s)); };
  { const d = copy(); resign(d, (j) => { j.reused_assets = [j.reused_assets[0].replace(/sha256:[0-9a-f]{64}/, `sha256:${'0'.repeat(64)}`)]; }); assert.ok(lean08Problems(d, at).includes('pin: RECEIPT_SILK_REFUSED')); }
  { const d = copy(); resign(d, (j) => { j.reused_assets = [j.reused_assets[0].replace('platform.i18n-locale-invariants', 'platform.no-such-silk')]; }); assert.ok(lean08Problems(d, at).includes('pin: RECEIPT_SILK_REFUSED')); }
  { const d = copy(); const f = path.join(d, 'ENVIRONMENT.md'); writeFileSync(f, readFileSync(f, 'utf8').split('~/.claude/CLAUDE.md').join('a user file')); assert.ok(lean08Problems(d, at).some((e) => e.includes('~/.claude/CLAUDE.md'))); }
  { const d = copy(); const s = JSON.parse(readFileSync(path.join(d, 'SOURCE.json'), 'utf8')); s.independentAgent = true; writeFileSync(path.join(d, 'SOURCE.json'), JSON.stringify(s)); assert.ok(lean08Problems(d, at).includes('independentAgent label')); }
});
