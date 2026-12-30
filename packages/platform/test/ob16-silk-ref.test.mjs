// [2026-12-28 10:04 PM Johnny Chu - Chu Hoàng Anh] OB-L3 — OB16-R2 lát A: tools/silk-ref.mjs kiểm tham chiếu Silk đóng khi lỗi, trên git thật của kho này
//   (catalog docs/silk/index.json ở thẻ v0.9.17 — bản open-kiot đang ghim) và qua tiến trình riêng (CLI) như app dùng sẽ gọi:
//   tham chiếu đúng ⇒ đạt; id bịa / sai digest / sai version / sai dạng / ref chưa có ⇒ từ chối, không tính; biên nhận không có Silk nào ⇒ từ chối.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const TOOL = path.join(ROOT, 'tools/silk-ref.mjs');
const S = await import(new URL('../../../tools/silk-ref.mjs', import.meta.url).href);
const TAG = 'v0.9.17';
const ID = 'platform.i18n-locale-invariants';
const hasTag = (() => { try { execFileSync('git', ['-C', ROOT, 'cat-file', '-e', `${TAG}^{commit}`], { stdio: 'ignore' }); return true; } catch { return false; } })();
// Bản sao nông của CI không có thẻ: kiểm ở HEAD (cùng công cụ, cùng catalog) thay vì bỏ qua — bỏ qua không phải đạt.
const AT = hasTag ? TAG : 'HEAD';
const skip = false;
const run = (...args) => spawnSync(process.execPath, [TOOL, ...args, '--at', AT], { cwd: ROOT, encoding: 'utf8' });

test('OB16 tham chiếu đúng của một Silk chuẩn ⇒ ĐẠT; digest = sha256 tệp .silk.md ở bản ghim', { skip }, () => {
  const src = S.gitSource(ROOT, AT);
  const index = src.index();
  const item = index.items.find((x) => x.id === ID);
  const digest = S.sha256(src.readFile(AT, item.path));
  const ref = `hoanganh8389/open-silk:${ID}@${item.version}#sha256:${digest}`;
  assert.equal(run('ref', ID).stdout.trim(), ref, 'lệnh ref in đúng dạng đầy đủ dựng từ repo + id');
  const r = S.checkSilkRef(ref, index, src.readFile, AT);
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.digest, digest);
  // commit trong catalog là nơi nguồn của Silk resolve, có trước tệp .silk.md ⇒ không dùng làm chỗ đọc digest (Q009-28)
  assert.throws(() => src.readFile(item.commit, item.path), (e) => e.code === (hasTag ? 'FILE_MISSING' : e.code) && ['FILE_MISSING', 'COMMIT_MISSING'].includes(e.code));
});

test('OB16 id bịa / sai digest / sai version / sai dạng ⇒ TỪ CHỐI với mã riêng', { skip }, () => {
  const src = S.gitSource(ROOT, AT);
  const index = src.index();
  const good = run('ref', ID).stdout.trim();
  const d = good.split('#sha256:')[1];
  const cases = {
    SILK_UNKNOWN: `hoanganh8389/open-silk:platform.made-up@0.1.0#sha256:${d}`,
    SILK_DIGEST_MISMATCH: good.slice(0, -1) + (good.endsWith('0') ? '1' : '0'),
    SILK_VERSION_MISMATCH: good.replace('@0.1.0#', '@0.2.0#'),
    SILK_REF_FORMAT: `hoanganh8389/open-silk:${ID}`,
  };
  for (const [code, ref] of Object.entries(cases)) {
    const r = S.checkSilkRef(ref, index, src.readFile, AT);
    assert.equal(r.ok, false, code);
    assert.equal(r.code, code, `${ref}: ${JSON.stringify(r)}`);
  }
  // repo khác tên với catalog: không có ⇒ unknown, không "đoán" repo
  assert.equal(S.checkSilkRef(`someone/other:${ID}@0.1.0#sha256:${d}`, index, src.readFile, AT).code, 'SILK_UNKNOWN');
});

test('OB16 không chứng minh được ⇒ đóng khi lỗi: ref / commit chưa có, catalog sai khuôn', () => {
  const index = { schema_version: 'bizcity_silk_index@1', items: [{ id: 'x.y', repo: 'o/r', version: '1.0.0', commit: 'a'.repeat(40), path: 'docs/silk/x.y.silk.md' }] };
  const missing = () => { throw Object.assign(new Error('no'), { code: 'COMMIT_MISSING' }); };
  const ref = `o/r:x.y@1.0.0#sha256:${'b'.repeat(64)}`;
  assert.equal(S.checkSilkRef(ref, index, missing, 'v9').code, 'SILK_COMMIT_MISSING');
  assert.equal(S.checkSilkRef(ref, { items: index.items }, missing, 'v9').code, 'SILK_INDEX_INVALID');
  const readsSame = () => Buffer.from('nội dung');
  assert.equal(S.checkSilkRef(`o/r:x.y@1.0.0#sha256:${S.sha256(Buffer.from('nội dung'))}`, index, readsSame, 'v9').ok, true);
});

test('OB16 biên nhận qua tiến trình riêng: Silk đúng ⇒ thoát 0; có một Silk bịa ⇒ thoát 1 và không tính; không có Silk ⇒ thoát 1', { skip }, () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'ob16-'));
  try {
    const good = run('ref', ID).stdout.trim();
    const write = (name, assets) => { const f = path.join(dir, name); writeFileSync(f, JSON.stringify({ work_item: 'T', capability_learning: { reused_assets: assets } })); return f; };
    const ok = run('receipt', write('ok.json', [good, '@bizcity/web-shell/i18n#makeT']), '--json');
    assert.equal(ok.status, 0, ok.stdout + ok.stderr);
    const j = JSON.parse(ok.stdout);
    assert.deepEqual(j.results.map((r) => r.ok), [true]);
    assert.deepEqual(j.other, ['@bizcity/web-shell/i18n#makeT'], 'tài sản không phải Silk: liệt kê, không kiểm');
    const bad = run('receipt', write('bad.json', [good, `hoanganh8389/open-silk:platform.made-up@0.1.0#sha256:${'c'.repeat(64)}`]), '--json');
    assert.equal(bad.status, 1);
    const jb = JSON.parse(bad.stdout);
    assert.equal(jb.code, 'RECEIPT_SILK_REFUSED');
    assert.deepEqual(jb.results.map((r) => r.code ?? 'ok'), ['ok', 'SILK_UNKNOWN']);
    // tiền tố repo của catalog mà sai dạng: vẫn bị coi là Silk và bị từ chối (không lọt sang "khác")
    const half = run('receipt', write('half.json', ['hoanganh8389/open-silk:platform.i18n-locale-invariants']), '--json');
    assert.equal(half.status, 1);
    assert.equal(JSON.parse(half.stdout).results[0].code, 'SILK_REF_FORMAT');
    const none = run('receipt', write('none.json', []));
    assert.equal(none.status, 1);
    assert.match(none.stdout, /RECEIPT_NO_SILK/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// [2026-12-29 09:20 PM Johnny Chu - Chu Hoàng Anh] OB-L3 — L-277: dòng lệnh KHÔNG có --at (mặc định HEAD như tài liệu ghi); trước đây argv[0] bị lọc mất ⇒ in cách dùng, thoát 2
test('L-277: CLI không --at ⇒ chạy ở HEAD (ref / check), không in cách dùng', () => {
  const bare = (...args) => spawnSync(process.execPath, [TOOL, ...args], { cwd: ROOT, encoding: 'utf8' });
  const r = bare('ref', 'trust.authorization');
  assert.equal(r.status, 0, r.stderr);
  const ref = r.stdout.trim();
  assert.match(ref, /^hoanganh8389\/open-silk:trust\.authorization@\d+\.\d+\.\d+#sha256:[0-9a-f]{64}$/);
  assert.equal(ref, spawnSync(process.execPath, [TOOL, 'ref', 'trust.authorization', '--at', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).stdout.trim(), 'không --at = --at HEAD');
  const c = bare('check', ref);
  assert.equal(c.status, 0, c.stderr);
  const j = bare('ref', 'trust.authorization', '--json');
  assert.equal(j.status, 0, j.stderr);
  assert.equal(JSON.parse(j.stdout).at, 'HEAD');
  assert.equal(bare('khong-co-lenh').status, 2, 'lệnh lạ vẫn in cách dùng');
});

// [2026-12-29 11:07 PM Johnny Chu - Chu Hoàng Anh] OB-L3 — L-278: `pinned <thư mục>` không --at kiểm ở SOURCE.coreRef (bản lõi app ghim), --at vẫn thắng.
//   Trước đây mặc định HEAD ⇒ cả hai biên nhận ghim (open-kiot, lean08) bị TỪ CHỐI RECEIPT_SILK_REFUSED vì Silk i18n ở HEAD là 0.2.0, ở v0.9.17 là 0.1.0.
test('L-278: pinned không --at dùng SOURCE.coreRef; --at ghi đè', () => {
  const pins = ['open-kiot@4960488c', 'lean08-stock-labels@88451e23'].map((d) => path.join(ROOT, 'docs/receipts/external', d));
  for (const d of pins) {
    const core = S.pinnedCoreRef(d);
    assert.equal(core, TAG, `${d}: SOURCE.coreRef`);
    const bare = spawnSync(process.execPath, [TOOL, 'pinned', d, '--json'], { cwd: ROOT, encoding: 'utf8' });
    if (hasTag) {
      assert.equal(bare.status, 0, bare.stdout + bare.stderr);
      assert.equal(JSON.parse(bare.stdout).at, TAG, 'không --at ⇒ kiểm ở coreRef');
      const head = spawnSync(process.execPath, [TOOL, 'pinned', d, '--at', 'HEAD', '--json'], { cwd: ROOT, encoding: 'utf8' });
      assert.equal(JSON.parse(head.stdout).at, 'HEAD', '--at thắng coreRef');
    } else {
      // bản sao nông không có thẻ: công cụ phải ĐÒI đúng coreRef (không lặng lẽ dùng HEAD) — vẫn là kiểm thật, không bỏ qua
      assert.equal(bare.status, 2);
      assert.match(bare.stderr, new RegExp(`ở ${TAG.replace(/\./g, '\\.')}`));
    }
  }
  assert.equal(S.pinnedCoreRef(path.join(ROOT, 'khong-co-thu-muc')), null);
});
