// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-31 05:47 PM Johnny Chu - Chu Hoàng Anh] APR100 C1 (PHASE-009 doc 63) — module Nhân sự THẬT của open-ketoan, đóng gói một lần, cài lên H2 và chạy 27 action HR-P0
//   trên Postgres thật dưới vai oc_app. H2 không có sổ cái. Gói không nằm trong repo này: C1_NHAN_SU_ARTIFACT trỏ tới thư mục do
//   `node scripts/dong-goi-module.mjs nhan-su` của open-ketoan sinh ra; không có ⇒ SKIP (SKIP không phải đạt).
//   Bằng chứng chỉ cho phần máy chủ trên H2: chưa có màn hình web, chưa có open-kiot (H3).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { csdlMoi, skip as noDb, themDonVi, nguoi } from '../../platform/test/_csdl.mjs';
import { installArtifact } from '../src/module-install-artifact.mjs';

const PACK = process.env.C1_NHAN_SU_ARTIFACT;
const skip = noDb || (!PACK && 'không có C1_NHAN_SU_ARTIFACT');
const HERE = path.dirname(fileURLToPath(import.meta.url));
process.env.DB_SET_ROLE = 'oc_app';
let TMP, APP, url, L, Ports, A, H2, S, db, runAction, withRequestContext, t1, t2, acts, D;
if (!skip) {
  TMP = mkdtempSync(path.join(HERE, '.tmp-c1-'));
  APP = path.join(TMP, 'h2'); mkdirSync(APP, { recursive: true });
  cpSync(path.join(PACK, 'libraries'), path.join(APP, 'libraries'), { recursive: true });
  process.env.BIZCITY_APP_ROOT = APP; // thư viện pháp lý đọc từ gốc app của H2 — đặt TRƯỚC mọi import dist
  url = await csdlMoi('oc_t_c1_h2');
}
/** Truy vấn kiểm bằng kết nối chủ bảng. */
const q = async (text, params = []) => { const c = new pg.Client({ connectionString: url }); await c.connect(); try { return (await c.query(text, params)).rows; } finally { await c.end(); } };
const inTenant = (t, fn) => withRequestContext({ requestId: 'c1', correlationId: 'c1', tenantId: String(t) }, fn);
const deps = (host) => ({ artifacts: A, hashDir: A.hashModuleDir, host, appModules: async () => ({ modules: [] }), install: (m, o) => L.installModules(m, { ...o, connectionString: url }) });
const caiDat = (host) => installArtifact({ appDir: APP, target: PACK, by: 'c1', policy: 'production' }, deps(host));

const QUYEN = ['employee-read', 'employee-create', 'employee-update', 'labor-contract-read', 'labor-contract-create', 'labor-contract-approve', 'labor-contract-cancel',
  'timesheet-read', 'timesheet-create', 'timesheet-approve', 'payroll-read', 'payroll-create', 'payroll-approve'].map((p) => `nhan-su:${p}`).concat('core:signed-in');
const daChay = new Set();
let k = 0;
/** Gọi action của gói đã cài; người 1 lập, người 2 duyệt. */
async function goi(id, input, { ai = 1, t = t1 } = {}) {
  const act = acts.get(`nhan-su.${id}`);
  assert.ok(act, `gói thiếu action nhan-su.${id}`);
  k += 1;
  const r = await runAction(act, input, { auth: nguoi(t, ai, ...QUYEN), requestId: `c1-${k}`, ...(act.effect === 'write' ? { idempotencyKey: `c1-key-${k}` } : {}) });
  daChay.add(id);
  return r.data;
}
const loi = async (p) => { try { await p; } catch (e) { return e.code; } return 'OK'; };

before(async () => {
  if (skip) return;
  L = await import('@bizcity/platform/core/module-lifecycle');
  Ports = await import('@bizcity/platform/core/ports');
  ({ runAction } = await import('@bizcity/platform/core/actions'));
  const { runMigrations } = await import('@bizcity/platform/db/migrate');
  const { PLATFORM_MIGRATIONS_DIR } = await import('@bizcity/platform/db/paths');
  ({ db } = await import('@bizcity/platform/db/client'));
  ({ withRequestContext } = await import('@bizcity/platform/core/request-context'));
  A = await import('@bizcity/module-sdk/artifacts');
  H2 = await import('../../../examples/h2-reference-host/host.mjs');
  S = (await import('@bizcity/platform/core/libraries/index')).libraryPins;
  await runMigrations(() => {}, { connectionString: url, sources: [{ name: 'core', dir: PLATFORM_MIGRATIONS_DIR }, ...H2.H2_MIGRATIONS] });
  await q('GRANT SELECT, INSERT, UPDATE, DELETE ON h2_intake_request, h2_masterdata TO oc_app; GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO oc_app');
  t1 = await themDonVi(url, 'c1-a'); t2 = await themDonVi(url, 'c1-b');
  for (const t of [t1, t2]) await inTenant(t, () => H2.seedMasterdata(db, t, [{ kind: 'branch', code: 'CN01', name: 'Chi nhánh 1' },
    ...['NV01', 'NV02', 'NV03'].map((code) => ({ kind: 'employee', code, name: `Nhân viên ${code}` }))]));
});
after(async () => { L?.resetModules(); Ports?.clearPorts(); if (TMP) rmSync(TMP, { recursive: true, force: true }); await db?.destroy(); });

test('C1: host thiếu cổng approval từ chối gói nhân sự; không ghi gì', { skip }, async () => {
  const r = await caiDat({ ...H2.startH2(), libraries: S() });
  assert.deepEqual(r.errors.length, 1, r.errors.join(' | '));
  assert.match(r.errors[0], /approval/);
  assert.equal(existsSync(path.join(APP, 'modules', 'nhan-su')), false);
  assert.equal((await q("SELECT count(*)::int n FROM module_registry WHERE key = 'nhan-su'"))[0].n, 0);
});

test('C1: H2 cài gói nhân sự, suy giảm đúng phần sổ; băm thống nhất', { skip }, async () => {
  const r = await caiDat({ ...H2.startH2({ approval: true }), libraries: S() });
  assert.deepEqual(r.errors, []); assert.deepEqual(r.installed, ['nhan-su']);
  D = r.artifact.sha256;
  assert.deepEqual(r.degraded.find((d) => d.key === 'nhan-su').reasons.map((x) => `${x.need}:${x.mode}`).sort(),
    ['bizcity_read.ledger_entries:block', 'bizcity_read.ledger_lines:block', 'ledger.cancel:block', 'ledger.query:block', 'ledger.submit:block', 'ledger:block']);
  assert.equal((await q("SELECT build_hash FROM module_registry WHERE key = 'nhan-su'"))[0].build_hash, D);
  assert.equal(A.hashModuleDir(path.join(APP, 'modules', 'nhan-su')), D);
  const { loaded, skipped } = await A.loadModuleArtifacts({ appDir: APP });
  assert.deepEqual(skipped, []);
  const mod = loaded.find((m) => m.manifest.key === 'nhan-su');
  L.registerModules([mod]); H2.registerInstalledSettings(mod);
  acts = new Map(mod.actions.map((a) => [a.id, a]));
});

test('C1: 27 action HR-P0 chạy trên H2 (hồ sơ, hợp đồng, chấm công, đơn từ)', { skip, timeout: 300_000 }, async () => {
  // hồ sơ (6)
  assert.deepEqual((await goi('danh-muc.get', {})).branches.map((b) => b.code), ['CN01']);
  const nv = { branchCode: 'CN01', hireDate: '2026-01-01', wageRegion: 1, status: 'official' };
  await goi('nhan-vien.save', { code: 'NV01', fullName: 'Nhân viên một', ...nv });
  assert.equal(await loi(goi('nhan-vien.save', { code: 'NV99', fullName: 'Chưa có mã', ...nv })), 'VALIDATION_ERROR', 'mã không có ở danh mục của host');
  const nhap = await goi('nhap.nhan-vien', { dryRun: false, mode: 'create', rows: [{ row: 2, code: 'NV02', fullName: 'Nhân viên hai', branchCode: 'CN01', hireDate: '01/01/2026', wageRegion: '1', status: 'Chính thức' }] });
  assert.deepEqual([nhap.created, nhap.failed], [1, 0], JSON.stringify(nhap.rows));
  const ds = await goi('nhan-vien.list', {});
  assert.deepEqual(ds.items.map((x) => x.code), ['NV01', 'NV02']);
  const id1 = ds.items[0].id; const id2 = ds.items[1].id;
  const ct2 = await goi('nhan-vien.get', { id: id2 });
  const ngung = await goi('nhan-vien.ngung', { id: id2, version: ct2.version, active: false });
  await goi('nhan-vien.ngung', { id: id2, version: ngung.version, active: true });
  // hợp đồng (5): lương dưới tối thiểu vùng bị thư viện pháp lý chặn
  const hd = (no, employeeId, baseSalary) => ({ employeeId, contractNo: no, kind: 'indefinite', startDate: '2026-01-01', baseSalary });
  assert.equal(await loi(goi('hop-dong.save', hd('HD-THAP', id1, 1_000_000))), 'VALIDATION_ERROR');
  const c1 = (await goi('hop-dong.save', hd('HD-01', id1, 10_000_000))).contract;
  await goi('hop-dong.duyet', { id: c1.id, version: c1.version }, { ai: 2 });
  const nh = await goi('nhap.hop-dong', { dryRun: false, rows: [{ row: 2, employeeCode: 'NV02', contractNo: 'HD-02', kind: 'Không xác định thời hạn', startDate: '01/01/2026', baseSalary: '10.000.000', insured: 'Có' }] });
  assert.deepEqual([nh.created, nh.failed], [1, 0], JSON.stringify(nh.rows));
  const c2 = (await goi('hop-dong.list', { employeeId: id2 })).items[0];
  await goi('hop-dong.huy', { id: c2.id, version: c2.version, reason: 'Lập nhầm' });
  assert.deepEqual((await goi('hop-dong.list', {})).items.map((c) => [c.contractNo, c.status]).sort(), [['HD-01', 'running'], ['HD-02', 'cancelled']]);
  // ca (2)
  assert.equal((await goi('ca.save', { code: 'HC', name: 'Hành chính', startTime: '08:00', endTime: '17:00', breakMinutes: 60 })).workHours, 8);
  assert.equal((await goi('ca.list', {})).count, 1);
  // đơn từ (5) — người lập không tự duyệt
  const don = (x) => goi('don-tu.lap', { employeeId: id1, halfDay: false, hours: 0, nightHours: 0, reason: 'Việc gia đình', ...x });
  const d1 = await don({ kind: 'unpaid', fromDate: '2026-12-07', toDate: '2026-12-07' });
  assert.equal(await loi(goi('don-tu.duyet', { id: d1.id, version: d1.version })), 'FORBIDDEN');
  assert.equal((await goi('don-tu.duyet', { id: d1.id, version: d1.version }, { ai: 2 })).status, 'approved');
  const d2 = await don({ kind: 'sick', fromDate: '2026-12-16', toDate: '2026-12-16' });
  await goi('don-tu.tu-choi', { id: d2.id, version: d2.version, note: 'Thiếu giấy' }, { ai: 2 });
  const d3 = await don({ kind: 'ot', fromDate: '2026-12-10', toDate: '2026-12-10', hours: 1 });
  await goi('don-tu.huy', { id: d3.id, version: d3.version, note: 'Lập nhầm' });
  assert.deepEqual((await goi('don-tu.list', {})).items.map((x) => x.status).sort(), ['approved', 'cancelled', 'rejected']);
  // bảng công (9)
  let b = await goi('bang-cong.lap', { period: '2026-12', branchCode: 'CN01' });
  const tai = async () => { b = await goi('bang-cong.get', { id: b.id }); return b; };
  const lam = async (verb, x = {}, o) => { await goi(`bang-cong.${verb}`, { id: b.id, version: b.version, ...x }, o); return tai(); };
  await lam('ngay', { days: [{ employeeId: id1, date: '2026-12-02', code: 'V' }] });
  const nc = await goi('nhap.ngay-cong', { id: b.id, dryRun: true, rows: [{ row: 2, employeeCode: 'NV01', date: '03/12/2026', code: 'V' }] });
  assert.equal(nc.failed, 0, JSON.stringify(nc.rows));
  await lam('sua', { standardDays: 27, weeklyOff: [0], holidays: [] });
  assert.equal((await lam('chot', {}, { ai: 2 })).status, 'closed');
  assert.equal((await lam('mo-lai', { reason: 'Sửa công' }, { ai: 2 })).status, 'open');
  assert.equal((await lam('huy', { reason: 'Thử' }, { ai: 2 })).status, 'cancelled');
  assert.equal((await goi('bang-cong.list', {})).items.length, 1);
  const P0 = ['nhan-vien.list', 'nhan-vien.get', 'nhan-vien.save', 'nhan-vien.ngung', 'nhap.nhan-vien', 'danh-muc.get', 'hop-dong.list', 'hop-dong.save', 'hop-dong.duyet', 'hop-dong.huy',
    'nhap.hop-dong', ...['lap', 'list', 'get', 'ngay', 'sua', 'chot', 'mo-lai', 'huy'].map((x) => `bang-cong.${x}`), 'ca.list', 'ca.save',
    ...['lap', 'list', 'duyet', 'tu-choi', 'huy'].map((x) => `don-tu.${x}`), 'nhap.ngay-cong'];
  assert.equal(P0.length, 27);
  assert.deepEqual(P0.filter((x) => !daChay.has(x)), [], 'action P0 chưa có lần chạy đạt');
});

test('C1: đơn vị khác không thấy dữ liệu; phần sổ bị chặn CAPABILITY_MISSING; cài lại cùng gói không đổi', { skip }, async () => {
  assert.equal((await goi('nhan-vien.list', { active: 'all' }, { t: t2 })).count, 0);
  assert.equal((await q('SELECT count(DISTINCT tenant_id)::int n FROM mod_nhan_su.employees'))[0].n, 1);
  // chưa khai tài khoản doanh thu ⇒ không hỏi sổ, doanh thu để trống (không phải số 0 giả); khai rồi ⇒ phải hỏi sổ ⇒ host không có ⇒ từ chối
  const chiPhi = () => goi('bao-cao.chi-phi-nhan-su', { period: '2026-12' });
  assert.deepEqual((await chiPhi()).revenueAccounts, []);
  await q(`UPDATE tenants SET settings = jsonb_set(coalesce(settings, '{}'::jsonb), '{nhan_su}', '{"revenue_accounts": "511"}'::jsonb) WHERE id = $1::bigint`, [t1]);
  assert.equal(await loi(chiPhi()), 'CAPABILITY_MISSING');
  const re = await caiDat({ ...H2.startH2({ approval: true }), libraries: S() });
  assert.deepEqual(re.errors, []); assert.ok(re.unchanged.includes('nhan-su'));
});
