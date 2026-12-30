// [2026-12-29 03:29 AM Johnny Chu - Chu Hoàng Anh] OB-L3 — cổng trước merge tools/kiem-truoc-merge.mjs: bắt máy kiểm in "KHÔNG ĐẠT" / "FAIL" mà thoát 0
//   (chuỗi `&&` cũ của test:chuoi cho qua — đỏ trước), không nhầm "0 FAIL" là lỗi, SKIP khi thiếu bizcity-platform không phải ĐẠT (--strict ⇒ hỏng).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const TOOL = fileURLToPath(new URL('../../../tools/kiem-truoc-merge.mjs', import.meta.url));
const { lyDoTrongChu } = await import(new URL('../../../tools/kiem-truoc-merge.mjs', import.meta.url).href);

/** Dựng thư mục giả: mỗi máy kiểm là một tệp .mjs in `chu` rồi thoát `ma`. */
function dung(mays) {
  const dir = mkdtempSync(path.join(tmpdir(), 'kiem-tm-'));
  const ds = mays.map((m, i) => {
    writeFileSync(path.join(dir, `may${i}.mjs`), `console.log(${JSON.stringify(m.chu)}); process.exit(${m.ma ?? 0});\n`);
    return { ten: m.ten ?? `may${i}`, tep: `may${i}.mjs`, ...(m.extra ?? {}) };
  });
  writeFileSync(path.join(dir, 'ds.json'), JSON.stringify(ds));
  return { dir, ds: path.join(dir, 'ds.json') };
}
const chayCong = (ds, ...doi) => spawnSync(process.execPath, [TOOL, '--danh-sach', ds, ...doi], { encoding: 'utf8', env: { ...process.env, BIZCITY_PLATFORM_DIR: path.join(tmpdir(), 'khong-co-nen-' + process.pid) } });

test('đỏ trước: máy kiểm in KHÔNG ĐẠT mà thoát 0 lọt chuỗi && cũ, cổng mới bắt', () => {
  const { dir, ds } = dung([{ chu: 'kiem-x: mới 1 — KHÔNG ĐẠT', ma: 0 }]);
  const cu = spawnSync(process.execPath, [path.join(dir, 'may0.mjs')], { encoding: 'utf8' });
  assert.equal(cu.status, 0, 'chuỗi && cũ chỉ nhìn mã thoát ⇒ cho qua (đây là lỗi cần chặn)');
  const r = chayCong(ds);
  assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /KHÔNG ĐẠT · \d+ ms · in "KHÔNG ĐẠT"/);
  assert.match(r.stdout, /— KHÔNG ĐẠT$/m);
});

test('FAIL đếm 0 không phải lỗi; 1 FAIL, 10 FAIL, BỊ CHẶN, thoát ≠ 0 là lỗi', () => {
  assert.equal(lyDoTrongChu('7 PASS · 0 FAIL · 9 SKIP — ĐẠT'), null);
  assert.equal(lyDoTrongChu('RESULT: PASS'), null);
  assert.equal(lyDoTrongChu('6 PASS · 1 FAIL'), 'in "FAIL"');
  assert.equal(lyDoTrongChu('10 FAIL'), 'in "FAIL"');
  assert.equal(lyDoTrongChu('RESULT: FAIL'), 'in "FAIL"');
  assert.equal(lyDoTrongChu('mới 0 — BỊ CHẶN'), 'in "BỊ CHẶN"');
  const { ds } = dung([{ chu: '7 PASS · 0 FAIL — ĐẠT' }, { chu: 'im lặng', ma: 1 }]);
  const r = chayCong(ds);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /✓ may0 .*ĐẠT/);
  assert.match(r.stdout, /✗ may1 .*thoát 1/);
});

test('mọi máy kiểm đạt ⇒ thoát 0; mức "bao" hỏng chỉ in, không chặn', () => {
  const { ds } = dung([{ chu: 'ok — ĐẠT' }, { chu: 'mới 2 — KHÔNG ĐẠT', extra: { muc: 'bao', ghiChu: 'chưa cho chặn' } }]);
  const r = chayCong(ds);
  assert.equal(r.status, 0, r.stdout);
  assert.match(r.stdout, /KHÔNG ĐẠT \(báo, không chặn\).*chưa cho chặn/);
  assert.match(r.stdout, /FAIL chặn 0 · SKIP 0 · PASS 1 · báo hỏng 1 — ĐẠT/);
});

test('thiếu bizcity-platform ⇒ SKIP (không tính đạt); --strict ⇒ hỏng; --nhom lọc nhóm', () => {
  const { ds } = dung([{ chu: 'ok' }, { chu: 'ok', extra: { canNen: true } }, { chu: 'KHÔNG ĐẠT', extra: { nhom: 'sau' } }]);
  const truoc = chayCong(ds, '--nhom', 'truoc');
  assert.equal(truoc.status, 0, truoc.stdout);
  assert.match(truoc.stdout, /FAIL chặn 0 · SKIP 1 · PASS 1/);
  assert.doesNotMatch(truoc.stdout, /may2/);
  assert.equal(chayCong(ds, '--nhom', 'truoc', '--strict').status, 1);
  assert.equal(chayCong(ds, '--nhom', 'sau').status, 1);
  assert.equal(chayCong(ds, '--nhom', 'sai').status, 2);
});

test('bộ phân tích chưa cài (depcruise: missing) ⇒ SKIP, không ĐẠT', () => {
  const nen = mkdtempSync(path.join(tmpdir(), 'nen-'));
  const { ds } = dung([{ chu: 'R-STD-LCQ-8: depcruise: missing — chưa cài\nmới 0 — BỊ CHẶN', ma: 1, extra: { canNen: true, muc: 'bao' } }]);
  const r = spawnSync(process.execPath, [TOOL, '--danh-sach', ds], { encoding: 'utf8', env: { ...process.env, BIZCITY_PLATFORM_DIR: nen } });
  assert.equal(r.status, 0, r.stdout);
  assert.match(r.stdout, /· may0 .*SKIP.*npm ci/);
  assert.match(r.stdout, /FAIL chặn 0 · SKIP 1 · PASS 0/);
});

// [2026-12-29 04:14 AM Johnny Chu - Chu Hoàng Anh] OB-L3 — kiem-i18n chặn (OB-L0 sau #1146): mức chặn, cần bizcity-platform (thiếu ⇒ SKIP)
test('kiem-i18n ở mức chặn và cần bizcity-platform (thiếu ⇒ SKIP, không ĐẠT)', async () => {
  const { DANH_SACH } = await import(new URL('../../../tools/kiem-truoc-merge.mjs', import.meta.url).href);
  const m = DANH_SACH.find((x) => x.ten === 'kiem-i18n --check');
  assert.ok(m && (m.muc ?? 'chan') === 'chan' && m.canNen === true, JSON.stringify(m));
});

// [2026-12-30 12:30 AM Johnny Chu - Chu Hoàng Anh] OB-L1 — #1193 đổi tệp của minimal-app + personal-assets mà không ghi lại digest (TPL-4); cổng không có
//   máy kiểm khuôn nên không thấy. Nay cổng chạy `opensilk-template list` ở mức chặn: một khuôn sửa tệp mà không `digest --write` ⇒ thoát 1.
test('khuôn đổi tệp mà không ghi lại digest ⇒ máy kiểm khuôn của cổng thoát 1 (TPL-4); khuôn trong repo ⇒ 0', async () => {
  const { cpSync, readFileSync: rf, rmSync } = await import('node:fs');
  const { DANH_SACH } = await import(new URL('../../../tools/kiem-truoc-merge.mjs', import.meta.url).href);
  const m = DANH_SACH.find((x) => x.ten === 'opensilk-template list');
  assert.ok(m && (m.muc ?? 'chan') === 'chan' && !m.canNen && m.nhom === undefined, JSON.stringify(m));
  const run = (env = {}) => spawnSync(process.execPath, [m.tep, ...(m.doi ?? [])], { encoding: 'utf8', env: { ...process.env, ...env }, timeout: 60_000 });
  assert.equal(run().status, 0, 'khuôn trong repo khớp digest');
  const reg = mkdtempSync(path.join(tmpdir(), 'kiem-tm-khuon-'));
  try {
    const root = fileURLToPath(new URL('../../..', import.meta.url));
    const copy = path.join(reg, 'minimal-app-sua');
    cpSync(path.join(root, 'templates', 'minimal-app'), copy, { recursive: true, filter: (s) => !s.includes('node_modules') });
    writeFileSync(path.join(copy, 'run.mjs'), `${rf(path.join(copy, 'run.mjs'), 'utf8')}\n// đổi một dòng, không ghi lại digest\n`);
    const r = run({ OPENSILK_TEMPLATES: reg });
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.match(r.stdout + r.stderr, /TPL-4/);
  } finally { rmSync(reg, { recursive: true, force: true }); }
});

// [2026-12-30 07:03 PM Johnny Chu - Chu Hoàng Anh] OB-L2 L-298 — đỏ trước / xanh sau cho máy kiểm dấu xung đột. Dấu được ghép bằng chuỗi để chính tệp này
//   không có dòng nào bắt đầu bằng dấu (nó cũng là tệp được git theo dõi).
const M = { open: '<'.repeat(7), mid: '='.repeat(7), close: '>'.repeat(7) };
test('L-298: dấu xung đột trong CHANGELOG.md của một nhánh ⇒ cổng KHÔNG ĐẠT (FAIL chặn 1); nhánh sạch ⇒ ĐẠT; tiêu đề setext "=======" không phải dấu', async () => {
  const { rmSync } = await import('node:fs');
  const K = await import(new URL('../../../tools/kiem-dau-xung-dot.mjs', import.meta.url).href);
  const { DANH_SACH } = await import(new URL('../../../tools/kiem-truoc-merge.mjs', import.meta.url).href);
  const m = DANH_SACH.find((x) => x.ten === 'kiem-dau-xung-dot');
  assert.ok(m && (m.muc ?? 'chan') === 'chan' && !m.canNen && m.nhom === undefined, JSON.stringify(m));
  assert.deepEqual(K.EXCLUDE, {}, 'no fixture holds markers on purpose today; adding one needs its reason here');
  assert.deepEqual(K.markersIn('Title\n' + M.mid + '\ntext'), [], 'a setext heading is not a marker');
  assert.deepEqual(K.markersIn('a\n' + M.open + ' HEAD\nx\n' + M.mid + '\ny\n' + M.close + ' origin/main\n').map((x) => x.line), [2, 4, 6]);
  const repo = mkdtempSync(path.join(tmpdir(), 'kiem-dxd-'));
  try {
    const g = (...a) => spawnSync('git', ['-C', repo, ...a], { encoding: 'utf8' });
    g('init', '-q'); g('config', 'user.email', 't@t'); g('config', 'user.name', 't');
    const changelog = (body) => '# Changelog\n\n## [Chưa phát hành]\n\n' + body;
    writeFileSync(path.join(repo, 'CHANGELOG.md'), changelog('- one\n'));
    writeFileSync(path.join(repo, 'logo.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 1]));
    g('add', '-A'); g('commit', '-qm', 'clean');
    const ds = path.join(repo, '..', path.basename(repo) + '-ds.json');
    writeFileSync(ds, JSON.stringify([{ ten: m.ten, tep: m.tep, doi: ['--root', repo] }]));
    let r = chayCong(ds);
    assert.equal(r.status, 0, r.stdout); assert.match(r.stdout, /FAIL chặn 0/);
    writeFileSync(path.join(repo, 'CHANGELOG.md'), changelog(M.open + ' HEAD\n- mine\n' + M.mid + '\n- theirs\n' + M.close + ' origin/main\n'));
    g('commit', '-qam', 'merge left markers');
    r = chayCong(ds);
    assert.equal(r.status, 1, r.stdout);
    assert.match(r.stdout, /FAIL chặn 1/);
    assert.match(r.stdout, /CHANGELOG\.md:5: conflict marker/);
    rmSync(ds, { force: true });
  } finally { rmSync(repo, { recursive: true, force: true }); }
});
