// [2026-12-29 03:40 AM Johnny Chu - Chu Hoàng Anh] OB-L3 — OB16-R2: biên nhận dùng lại Silk của open-kiot (#303, 4960488c) được ghim byte-y-hệt ở
//   docs/receipts/external/open-kiot@4960488c/ kèm SOURCE.json (repo, commit, sha256, coreRef). Bản ghim phải băm đúng sha256 và tham chiếu Silk
//   trong nó phải ĐẠT ở bản lõi app ghim (v0.9.17; bản sao nông không có thẻ ⇒ HEAD, cùng công cụ — bỏ qua không phải đạt).
//   Đỏ trước: đổi một byte của bản ghim / sửa sha256 trong SOURCE.json / bỏ tệp ⇒ TỪ CHỐI với mã riêng.
//   Phần "tác tử độc lập với chủ lõi" của OB16-R2 KHÔNG được chứng minh ở đây (SOURCE.json independentAgent = false).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const TOOL = path.join(ROOT, 'tools/silk-ref.mjs');
const S = await import(new URL('../../../tools/silk-ref.mjs', import.meta.url).href);
const PIN = path.join(ROOT, 'docs/receipts/external/open-kiot@4960488c');
const SRC = JSON.parse(readFileSync(path.join(PIN, 'SOURCE.json'), 'utf8'));
const hasTag = (() => { try { execFileSync('git', ['-C', ROOT, 'cat-file', '-e', `${SRC.coreRef}^{commit}`], { stdio: 'ignore' }); return true; } catch { return false; } })();
const AT = hasTag ? SRC.coreRef : 'HEAD';
const src = S.gitSource(ROOT, AT);
const index = src.index();
const copy = () => { const d = mkdtempSync(path.join(tmpdir(), 'ob16-pin-')); cpSync(PIN, d, { recursive: true }); return d; };

test('OB16 bản ghim thật: sha256 khớp SOURCE.json, tham chiếu Silk ĐẠT; nguồn ghi đủ repo + commit + PR', () => {
  assert.equal(SRC.repo, 'hoanganh8389/open-kiot');
  assert.equal(SRC.commit, '4960488ccbedeefeabf9a6fff4e23bf24274a112');
  assert.equal(SRC.independentAgent, false, 'phần tác tử độc lập chưa có — không được ghi là có');
  assert.equal(createHash('sha256').update(readFileSync(path.join(PIN, SRC.file))).digest('hex'), SRC.sha256);
  const r = S.checkPinned(PIN, index, src.readFile, AT);
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.results.length, 1);
  assert.match(r.results[0].ref, /:platform\.i18n-locale-invariants@0\.1\.0#sha256:/);
  const cli = spawnSync(process.execPath, [TOOL, 'pinned', PIN, '--at', AT], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(cli.status, 0, cli.stdout + cli.stderr);
  assert.match(cli.stdout, /ĐẠT/);
});

test('OB16 đỏ trước: lệch một byte ⇒ PIN_HASH_MISMATCH (thoát 1); sửa sha256 ghim ⇒ lệch; thiếu tệp ⇒ PIN_FILE_MISSING', () => {
  const d = copy();
  try {
    const f = path.join(d, SRC.file);
    const body = readFileSync(f, 'utf8');
    writeFileSync(f, body.replace('"applicable"', '"applicable "'));
    const r = S.checkPinned(d, index, src.readFile, AT);
    assert.equal(r.ok, false);
    assert.equal(r.code, 'PIN_HASH_MISMATCH');
    const cli = spawnSync(process.execPath, [TOOL, 'pinned', d, '--at', AT], { cwd: ROOT, encoding: 'utf8' });
    assert.equal(cli.status, 1);
    assert.match(cli.stdout, /TỪ CHỐI \(PIN_HASH_MISMATCH/);

    writeFileSync(f, body);
    const so = JSON.parse(readFileSync(path.join(d, 'SOURCE.json'), 'utf8'));
    writeFileSync(path.join(d, 'SOURCE.json'), JSON.stringify({ ...so, sha256: '0'.repeat(64) }));
    assert.equal(S.checkPinned(d, index, src.readFile, AT).code, 'PIN_HASH_MISMATCH');
    writeFileSync(path.join(d, 'SOURCE.json'), JSON.stringify({ ...so, commit: 'abc' }));
    assert.equal(S.checkPinned(d, index, src.readFile, AT).code, 'PIN_SOURCE_INVALID');
    writeFileSync(path.join(d, 'SOURCE.json'), JSON.stringify(so));
    rmSync(f);
    assert.equal(S.checkPinned(d, index, src.readFile, AT).code, 'PIN_FILE_MISSING');
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test('OB16 bản ghim băm đúng nhưng tham chiếu Silk sai digest (đã sửa cả sha256 ghim) ⇒ vẫn TỪ CHỐI ở bước Silk', () => {
  const d = copy();
  try {
    const f = path.join(d, SRC.file);
    const body = readFileSync(f, 'utf8').replace(/#sha256:([0-9a-f]{63})([0-9a-f])/, (_, a, b) => `#sha256:${a}${b === '0' ? '1' : '0'}`);
    writeFileSync(f, body);
    const so = JSON.parse(readFileSync(path.join(d, 'SOURCE.json'), 'utf8'));
    writeFileSync(path.join(d, 'SOURCE.json'), JSON.stringify({ ...so, sha256: createHash('sha256').update(body).digest('hex') }));
    const r = S.checkPinned(d, index, src.readFile, AT);
    assert.equal(r.ok, false);
    assert.equal(r.code, 'RECEIPT_SILK_REFUSED');
  } finally { rmSync(d, { recursive: true, force: true }); }
});
