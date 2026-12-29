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
