// [2026-12-28 07:29 PM Johnny Chu - Chu Hoàng Anh] CER-L1 (PHASE-009 doc 62 §7 mục 4–5, Q009-23) — mặt hợp đồng Mua hàng di động, trên Postgres thật:
//   cổng `accounting.intake` / `masterdata.read` là khoá cổng của lõi (providePort / resolvePort / listPorts — không sổ thứ hai); Mua hàng chỉ GỬI yêu cầu, không ghi sổ;
//   sự kiện `mua-hang.purchase.approved@1`: lược đồ chặt (chỉ mã và số), dedupeKey = docKey@phiên bản ⇒ phát lại không trùng trong outbox;
//   cài Mua hàng lên host thiếu `accounting.intake` (host DẪN XUẤT — hostDescription của CER-A4) ⇒ từ chối, không ghi sổ module; `degradation` chỉ cứu phần manifest khai.
//   Đỏ-trước: trên main trước lát này, hợp đồng (khoá cổng, lược đồ sự kiện) chưa có trong @bizcity/contracts ⇒ tệp này không chạy được.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { sql } from 'kysely';
import { csdlMoi, skip, themDonVi } from './_csdl.mjs';

const C = await import('@bizcity/contracts');
const url = await csdlMoi('oc_t_cer_l1_purchase');
const L = await import('../dist/core/module-lifecycle.js');
const Ports = await import('../dist/core/ports.js');
const { hostDescription } = await import('../dist/core/host-description.js');
const Ev = await import('../dist/core/events.js');
const { db } = await import('../dist/db/client.js');
// [2026-12-29 02:34 AM Johnny Chu - Chu Hoàng Anh] CER-L1 — câu đọc của test gắn đơn vị như production (withKnownTenant); dưới oc_app RLS đóng khi thiếu đơn vị.
const { withKnownTenant } = await import('../dist/core/security/tenant-bind.js');
after(async () => { L.resetModules(); Ports.clearPorts(); await db.destroy(); });

/** Module Mua hàng P0 (chỉ manifest — mã nghiệp vụ ở open-ketoan, CER-L3). */
const purchase = (extra = {}) => ({
  manifest: {
    key: 'mua-hang', version: '0.1.0',
    requires: { capabilities: [C.ACCOUNTING_INTAKE_PORT.name, C.MASTERDATA_READ_PORT.name] },
    ports: { requires: [{ name: C.ACCOUNTING_INTAKE_PORT.name, version: '^1' }, { name: C.MASTERDATA_READ_PORT.name, version: '^1' }] },
    ...extra,
  },
});
const install = (m) => L.installModules([m], { by: 'cer-l1', hashOf: L.hashOfIdentity, connectionString: url, host: hostDescription() });
const registryRow = async (key) => (await sql`SELECT version, status, history FROM module_registry WHERE key = ${key}`.execute(db)).rows[0];

test('hợp đồng: khoá cổng đúng khuôn lõi, nối được bằng providePort / resolvePort; intake chỉ nhận yêu cầu (không có hàm ghi sổ)', () => {
  for (const k of [C.ACCOUNTING_INTAKE_PORT, C.MASTERDATA_READ_PORT]) {
    assert.match(k.name, Ports.PORT_NAME_RE);
    assert.deepEqual(Ports.definePort(k.name), { name: k.name }, 'cùng hình definePort');
  }
  const seen = [];
  Ports.providePort(C.ACCOUNTING_INTAKE_PORT, () => ({ async request(i) { seen.push(i.idempotencyKey); return { status: 'accepted', requestId: 'r1', docKey: i.source.docKey }; } }));
  const call = { tx: db, auth: undefined, tenantId: '1', actionId: 'mua-hang.purchase.approve', effect: 'write' };
  const port = Ports.resolvePort(C.ACCOUNTING_INTAKE_PORT, call);
  assert.deepEqual(Object.keys(port), ['request'], 'cổng intake chỉ có request — Mua hàng không ghi sổ');
  assert.ok(Ports.listPorts().includes('accounting.intake'));
  assert.ok(hostDescription().ports.includes('accounting.intake'), 'host dẫn xuất thấy cổng vừa gắn');
  Ports.clearPorts();
  assert.throws(() => Ports.resolvePort(C.MASTERDATA_READ_PORT, call), (e) => e.code === 'CAPABILITY_MISSING' || /CAPABILITY_MISSING/.test(String(e.code ?? e.message)));
});

test('sự kiện mua-hang.purchase.approved@1: lược đồ chặt, dedupeKey = docKey@phiên bản', () => {
  assert.deepEqual(C.PURCHASE_APPROVED_EVENT, { type: 'mua-hang.purchase.approved', version: 1, source: 'mua-hang' });
  const ok = { docKey: 'mh:PO-0001', purchaseId: 'PO-0001', docVersion: 2, approvedAt: '2026-12-28T19:30:00+07:00', partnerCode: 'NCC01', totals: { beforeTax: 100000, tax: 10000, total: 110000 }, lineCount: 3 };
  assert.equal(C.purchaseApprovedV1Schema.parse(ok).currency, 'VND');
  assert.equal(C.purchaseApprovedV1Schema.safeParse({ ...ok, docKey: 'kt:PO-0001' }).success, false, 'docKey phải mh:<id>');
  assert.equal(C.purchaseApprovedV1Schema.safeParse({ ...ok, supplierName: 'Nguyễn Văn A' }).success, false, 'chỉ mã và số — trường lạ bị từ chối');
  assert.equal(C.purchaseApprovedV1Schema.safeParse({ ...ok, docVersion: 0 }).success, false);
  assert.equal(C.purchaseApprovedDedupeKey('mh:PO-0001', 2), 'mh:PO-0001@2');
  assert.throws(() => C.purchaseApprovedDedupeKey('PO-0001', 2));
});

test('phát qua outbox: cùng docKey@phiên bản ⇒ một dòng; phiên bản mới ⇒ dòng mới', { skip }, async () => {
  const tenantId = await themDonVi(url, 'cerl1');
  const data = C.purchaseApprovedV1Schema.parse({ docKey: 'mh:PO-7', purchaseId: 'PO-7', docVersion: 1, approvedAt: '2026-12-28T12:00:00Z', partnerCode: 'NCC01', totals: { beforeTax: 1, tax: 0, total: 1 }, lineCount: 1 });
  const emit = (v) => Ev.emitEvent(db, { tenantId, type: C.PURCHASE_APPROVED_EVENT.type, version: C.PURCHASE_APPROVED_EVENT.version, source: C.PURCHASE_APPROVED_EVENT.source,
    subject: data.docKey, data: { ...data, docVersion: v }, actor: { kind: 'user', id: 'u1' }, dedupeKey: C.purchaseApprovedDedupeKey(data.docKey, v) });
  assert.ok(await emit(1)); assert.equal(await emit(1), null, 'phát lại cùng phiên bản ⇒ không trùng'); assert.ok(await emit(2));
  const rows = await withKnownTenant(db, tenantId, async () => (await sql`SELECT type, version, dedupe_key FROM event_outbox WHERE tenant_id = ${tenantId} ORDER BY seq`.execute(db)).rows);
  assert.deepEqual(rows, [{ type: 'mua-hang.purchase.approved', version: 1, dedupe_key: 'mh:PO-7@1' }, { type: 'mua-hang.purchase.approved', version: 1, dedupe_key: 'mh:PO-7@2' }]);
});

test('cài Mua hàng: host thiếu accounting.intake ⇒ từ chối, không ghi sổ; degradation chỉ cứu phần đã khai; đủ cổng ⇒ cài', { skip }, async () => {
  Ports.clearPorts();
  // ĐỎ: host không có cổng nào ⇒ từ chối (cả hai năng lực), không có dòng module_registry
  const none = await install(purchase());
  assert.deepEqual(none.installed, []);
  assert.ok(none.errors.some((e) => /mua-hang: .*accounting\.intake/.test(e)), none.errors.join(' | '));
  assert.equal(await registryRow('mua-hang'), undefined);
  // khai degradation cho masterdata.read thôi ⇒ thiếu accounting.intake vẫn từ chối (Q009-23: intake là lõi của P0)
  const half = await install(purchase({ degradation: { 'masterdata.read': 'readonly' } }));
  assert.deepEqual(half.installed, []);
  assert.ok(half.errors.some((e) => /accounting\.intake/.test(e)) && !half.errors.some((e) => /masterdata\.read/.test(e)), half.errors.join(' | '));
  assert.equal(await registryRow('mua-hang'), undefined);
  // host gắn accounting.intake, masterdata.read thiếu nhưng khai readonly ⇒ cài, báo degraded có lý do
  Ports.providePort(C.ACCOUNTING_INTAKE_PORT, () => ({ async request() { return { status: 'accepted', requestId: 'r', docKey: 'mh:x' }; } }));
  const deg = await install(purchase({ degradation: { 'masterdata.read': 'readonly' } }));
  assert.deepEqual(deg.errors, []); assert.deepEqual(deg.installed, ['mua-hang']);
  assert.deepEqual(deg.degraded.map((d) => [d.key, d.reasons.map((r) => `${r.need}:${r.mode}`)]), [['mua-hang', ['masterdata.read:readonly']]]);
  // gắn đủ ⇒ không còn suy giảm
  Ports.providePort(C.MASTERDATA_READ_PORT, () => ({ async partner() { return null; }, async product() { return null; }, async branch() { return null; } }));
  const full = await install(purchase());
  assert.deepEqual(full.errors, []); assert.deepEqual(full.degraded, []); assert.deepEqual(full.unchanged, ['mua-hang']);
  assert.equal((await registryRow('mua-hang')).status, 'active');
});
