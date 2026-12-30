// [2026-12-28 06:05 PM Johnny Chu - Chu Hoàng Anh] CER-A2 (PHASE-009 doc 63 §6 A2; fail-before F3, F4, F5) — kiểm lúc lập kế hoạch cài, trên Postgres thật:
//   F3 năng lực / cổng module cần mà host không có ⇒ lỗi lúc lập kế hoạch (không cài, không ghi sổ), trừ khi `degradation` khai ⇒ cài ở trạng thái suy giảm có lý do;
//      lời gọi vào phần thiếu vẫn bị từ chối bằng lỗi có cấu trúc (CAPABILITY_MISSING, 501) — không thành công giả;
//   F4 thư viện bắt buộc vắng / lệch ghim ⇒ lỗi; khai báo thư viện đọc từ manifest của chính module, không chỉ modules/<khoá>/ của host;
//   F5 khung nhìn bizcity_read.* khai mà CSDL đích không có ⇒ lỗi trước migration; có khung nhìn ⇒ cài.
//   Đỏ-trước: cùng module, KHÔNG truyền host (hành vi cũ) ⇒ được nhận im lặng — chính là lỗ hổng F3 / F4 / F5; module không khai trường mới chạy như cũ.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { sql } from 'kysely';
import { csdlMoi, skip } from './_csdl.mjs';

const url = await csdlMoi('oc_t_cer_a2');
const L = await import('../dist/core/module-lifecycle.js');
const P = await import('../dist/core/module-plan.js');
const Ports = await import('../dist/core/ports.js');
const Lib = await import('../dist/core/libraries/context.js');
const { db } = await import('../dist/db/client.js');
after(async () => { L.resetModules(); await db.destroy(); });

const CORE = ['data.tenant-tx', 'actions.runtime'];
// giống nhan-su (doc 63 §3): cần năng lực sổ cái của app; HR-S chạy được khi thiếu nếu khai degradation
const hr = (extra = {}) => ({ manifest: { key: 'nhan-su', version: '1.0.0', requires: { capabilities: [...CORE, 'ledger.submit', 'ledger.query'] }, ...extra } });
const dep = { manifest: { key: 'cham-cong', version: '1.0.0', requires: { capabilities: CORE } }, requires: { modules: { 'nhan-su': '^1' } } };
const keys = (r) => r.order.map((m) => m.manifest.key);
const registryRow = async (key) => (await sql`SELECT version, status FROM module_registry WHERE key = ${key}`.execute(db)).rows[0];

test('đỏ-trước / tương thích: không truyền host ⇒ như cũ (module cần ledger.* vẫn được nhận, degraded rỗng)', () => {
  const r = P.planModules([hr(), dep]);
  assert.deepEqual(r.errors, []); assert.deepEqual(keys(r), ['nhan-su', 'cham-cong']); assert.deepEqual(r.degraded, []);
});

// [2026-12-30 08:28 PM Johnny Chu - Chu Hoàng Anh] L-304 — kiểu nhận string (manifest JSON), nên chữ lạ phải đóng: thiếu năng lực vẫn là lỗi
test('L-304: chế độ degradation không có trong ba chế độ ⇒ như không khai: thiếu năng lực là lỗi, không phải suy giảm', () => {
  const bad = P.planModules([hr({ degradation: { 'ledger.submit': 'ignore', 'ledger.query': 'readonly' } })], { capabilities: CORE, ports: [] });
  assert.deepEqual(bad.order, []); assert.match(bad.errors.join('\n'), /ledger\.submit.*CAPABILITY_MISSING/); assert.doesNotMatch(bad.errors.join('\n'), /ledger\.query/);
  assert.equal(P.degradationMode(hr({ degradation: { x: 'hide' } }), 'x'), 'hide');
  assert.equal(P.degradationMode(hr({ degradation: { x: 'HIDE' } }), 'x'), undefined); assert.equal(P.degradationMode(hr({}), 'x'), undefined);
});

test('F3 lúc lập kế hoạch: năng lực thiếu ⇒ lỗi, module + module cần nó bị loại; cổng cấp (tiền tố) ⇒ đủ; degradation ⇒ giữ, có lý do', () => {
  const thieu = P.planModules([hr(), dep], { capabilities: CORE, ports: [] });
  assert.ok(thieu.errors.some((e) => /nhan-su: cần năng lực "ledger\.submit".*CAPABILITY_MISSING/.test(e)), thieu.errors.join(' | '));
  assert.ok(thieu.errors.some((e) => /cham-cong cần module "nhan-su"|nhan-su/.test(e)));
  assert.deepEqual(keys(thieu), [], 'module cần nhan-su cũng không cài');
  const coCong = P.planModules([hr(), dep], { capabilities: CORE, ports: ['ledger'] });
  assert.deepEqual(coCong.errors, []); assert.deepEqual(keys(coCong), ['nhan-su', 'cham-cong']);
  const coKhai = P.planModules([hr(), dep], { capabilities: [...CORE, 'ledger.submit', 'ledger.query'] });
  assert.deepEqual(coKhai.errors, []);
  const suyGiam = P.planModules([hr({ degradation: { 'ledger.submit': 'block', 'ledger.query': 'readonly' } }), dep], { capabilities: CORE, ports: [] });
  assert.deepEqual(suyGiam.errors, []); assert.deepEqual(keys(suyGiam), ['nhan-su', 'cham-cong']);
  assert.deepEqual(suyGiam.degraded.map((d) => [d.key, d.reasons.map((x) => `${x.need}:${x.mode}`)]), [['nhan-su', ['ledger.submit:block', 'ledger.query:readonly']]]);
});

test('F3 ports.requires: module khác cấp đúng / sai bản, host gắn cổng, thiếu ⇒ lỗi hoặc suy giảm', () => {
  const mh = (extra = {}) => ({ manifest: { key: 'mua-hang', version: '0.1.0', ports: { requires: [{ name: 'accounting.intake', version: '^1' }] }, ...extra } });
  const kt = (v) => ({ manifest: { key: 'ke-toan', version: '1.0.0', ports: { provides: [{ name: 'accounting.intake', version: v }] } } });
  assert.deepEqual(P.planModules([mh(), kt('1.2.0')], { ports: [] }).errors, []);
  assert.ok(P.planModules([mh(), kt('2.0.0')], { ports: [] }).errors.some((e) => /cần cổng "accounting\.intake" \^1, module khác cấp bản 2\.0\.0/.test(e)));
  assert.deepEqual(P.planModules([mh()], { ports: ['accounting.intake'] }).errors, []);
  assert.ok(P.planModules([mh()], { ports: [] }).errors.some((e) => /host chưa gắn nhà cung cấp/.test(e)));
  const d = P.planModules([mh({ degradation: { 'accounting.intake': 'hide' } })], { ports: [] });
  assert.deepEqual(d.errors, []); assert.equal(d.degraded[0].reasons[0].mode, 'hide');
  // không truyền ports ⇒ không kiểm (tương thích)
  assert.deepEqual(P.planModules([mh()]).errors, []);
});

test('F4 thư viện: bắt buộc vắng / lệch version / lệch contentHash ⇒ lỗi; khớp ghim, tuỳ chọn vắng ⇒ được', () => {
  const H = `sha256:${'a'.repeat(64)}`;
  const libs = new Map([['vn.tham-so-phap-ly', { version: '1.0.0', contentHash: H }]]);
  const m = (l) => ({ manifest: { key: 'nhan-su', version: '1.0.0', libraries: [l] } });
  assert.ok(P.planModules([m({ id: 'vn.khac', required: true })], { libraries: libs }).errors.some((e) => /thư viện bắt buộc "vn\.khac" không có trên host \(LIBRARY_MISSING\)/.test(e)));
  assert.deepEqual(P.planModules([m({ id: 'vn.khac' })], { libraries: libs }).errors, [], 'tuỳ chọn vắng ⇒ không lỗi');
  assert.ok(P.planModules([m({ id: 'vn.tham-so-phap-ly', required: true, version: '1.1.0' })], { libraries: libs }).errors.some((e) => /ghim 1\.1\.0, host có 1\.0\.0/.test(e)));
  assert.ok(P.planModules([m({ id: 'vn.tham-so-phap-ly', required: true, contentHash: `sha256:${'b'.repeat(64)}` })], { libraries: libs }).errors.some((e) => /LIBRARY_PIN_MISMATCH/.test(e)));
  assert.deepEqual(P.planModules([m({ id: 'vn.tham-so-phap-ly', required: true, version: '1.0.0', contentHash: H })], { libraries: libs }).errors, []);
  assert.deepEqual(P.planModules([m({ id: 'vn.khac', required: true })]).errors, [], 'không truyền libraries ⇒ như cũ');
});

test('F4 khai báo thư viện đọc từ manifest của chính module (module ngoài modules/ của host)', () => {
  Lib.resetModuleLibraryDecls();
  assert.deepEqual(Lib.moduleLibraryDecls('mod-ngoai'), [], 'đỏ-trước: chưa đăng ký ⇒ không thấy khai báo nào');
  L.registerModules([{ manifest: { key: 'mod-ngoai', version: '1.0.0', libraries: [{ id: 'vn.tham-so-phap-ly', at: 'docDate', required: true }] } }]);
  assert.deepEqual(Lib.moduleLibraryDecls('mod-ngoai').map((d) => `${d.id}@${d.at}`), ['vn.tham-so-phap-ly@docDate']);
  L.resetModules(); Lib.resetModuleLibraryDecls();
});

test('installModules + host trên Postgres: F3 thiếu năng lực ⇒ không cài, không ghi sổ; suy giảm ⇒ cài, lời gọi cổng thiếu vẫn bị từ chối có cấu trúc', { skip }, async () => {
  const host = { capabilities: CORE, ports: Ports.listPorts() };
  const r = await L.installModules([hr(), dep], { by: 'test', hashOf: L.hashOfIdentity, connectionString: url, host });
  assert.deepEqual(r.installed, []); assert.ok(r.errors.some((e) => /CAPABILITY_MISSING/.test(e)), r.errors.join(' | '));
  assert.equal(await registryRow('nhan-su'), undefined, 'không ghi sổ cài');
  const dry = await L.installModules([hr()], { by: 'test', hashOf: L.hashOfIdentity, host, dryRun: true });
  assert.deepEqual(dry.planned ?? [], [], 'dry-run báo cùng lỗi, không bước nào');

  const ok = await L.installModules([hr({ degradation: { 'ledger.submit': 'block', 'ledger.query': 'block' } }), dep], { by: 'test', hashOf: L.hashOfIdentity, connectionString: url, host });
  assert.deepEqual(ok.errors, []); assert.deepEqual(ok.installed, ['nhan-su', 'cham-cong']);
  assert.deepEqual(ok.degraded.map((d) => d.key), ['nhan-su']);
  assert.equal((await registryRow('nhan-su')).status, 'active');
  const LEDGER = Ports.definePort('ledger');
  assert.throws(() => Ports.resolvePort(LEDGER, { tx: db, auth: undefined, tenantId: '1', actionId: 'nhan-su.bang-luong.ghi-so', effect: 'write', dryRun: false }),
    (e) => e.code === 'CAPABILITY_MISSING' && e.httpStatus === 501, 'phần suy giảm: từ chối có cấu trúc, không thành công giả');
});

test('installModules + host trên Postgres: F5 khung nhìn bizcity_read.* thiếu ⇒ lỗi trước migration; có ⇒ cài; degradation data.read-views ⇒ suy giảm; không host ⇒ như cũ', { skip }, async () => {
  const reads = (key, extra = {}) => ({ manifest: { key, version: '1.0.0', data: { reads: ['bizcity_read.branches'] }, ...extra } });
  const host = {};
  const thieu = await L.installModules([reads('doc-cn')], { by: 'test', hashOf: L.hashOfIdentity, connectionString: url, host });
  assert.ok(thieu.errors.some((e) => /doc-cn: khung nhìn đọc khai mà CSDL đích không có: bizcity_read\.branches.*READ_VIEW_MISSING/.test(e)), thieu.errors.join(' | '));
  assert.equal(await registryRow('doc-cn'), undefined);
  const cu = await L.installModules([reads('doc-cn-cu')], { by: 'test', hashOf: L.hashOfIdentity, connectionString: url });
  assert.deepEqual(cu.installed, ['doc-cn-cu'], 'đỏ-trước: không host ⇒ nhận im lặng như cũ');
  const sg = await L.installModules([reads('doc-cn-sg', { degradation: { 'data.read-views': 'readonly' }, requires: { capabilities: ['data.read-views'] } })], { by: 'test', hashOf: L.hashOfIdentity, connectionString: url, host });
  assert.deepEqual(sg.installed, ['doc-cn-sg']); assert.equal(sg.degraded[0].reasons[0].need, 'data.read-views');

  // [2026-12-29 02:38 AM Johnny Chu - Chu Hoàng Anh] CER-A2 — khung nhìn là dữ liệu gieo của test: tạo bằng kết nối CHỦ (như migration ở production), không bằng `db` (dưới DB_SET_ROLE=oc_app không có quyền CREATE).
  const owner = new pg.Client({ connectionString: url }); await owner.connect();
  try {
    await owner.query('CREATE SCHEMA IF NOT EXISTS bizcity_read');
    await owner.query('CREATE OR REPLACE VIEW bizcity_read.branches AS SELECT 1 AS id');
  } finally { await owner.end(); }
  const co = await L.installModules([reads('doc-cn')], { by: 'test', hashOf: L.hashOfIdentity, connectionString: url, host });
  assert.deepEqual(co.errors, []); assert.deepEqual(co.installed, ['doc-cn']); assert.deepEqual(co.degraded, []);
});
