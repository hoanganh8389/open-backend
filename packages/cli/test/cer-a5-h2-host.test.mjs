// [2026-12-28 08:14 PM Johnny Chu - Chu Hoàng Anh] CER-A5 (PHASE-009 doc 62 §5 H2 / §6, doc 63 A5) — H2 reference host đầu – cuối trên Postgres thật:
//   đóng MỘT gói Mua hàng (dạng Purchase, chỉ SDK công khai) ⇒ băm D · host thiếu `accounting.intake` (host dẫn xuất) từ chối CÙNG gói D, không ghi gì ·
//   H2 đủ cổng cài CÙNG gói D (build_hash = lock = băm thư mục = D) · duyệt phiếu ⇒ `mua-hang.purchase.approved@1` giao MỘT lần ⇒ MỘT biên nhận intake ·
//   gửi lặp / phát lại / giao lại / cài lại ⇒ không có biên nhận thứ hai (intake trả `duplicate`, requestId đầu).
//   Bằng chứng tính di động (PM): cùng D ở mọi bước TRONG H2 — không nói gì về H1 (open-ketoan) / H3 (open-kiot): hai host đó còn là yêu cầu.
// [2026-12-29 01:57 AM Johnny Chu - Chu Hoàng Anh] CER-A5b — cầu outbox → intake DỜI vào subscriber của chính module (`mua-hang.accounting-intake`, subscriberPort của lõi #1102); H2 chỉ cấp cổng.
//   Chạy dưới vai ứng dụng oc_app (không superuser): RLS đóng khi thiếu đơn vị ⇒ subscriber phải chạy đúng đơn vị của sự kiện. Truy vấn kiểm của test đi bằng kết nối chủ bảng.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { csdlMoi, skip, themDonVi, nguoi } from '../../platform/test/_csdl.mjs';
import { packModule } from '../src/module-pack.mjs';
import { installArtifact } from '../src/module-install-artifact.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
// [2026-12-29 01:57 AM Johnny Chu - Chu Hoàng Anh] CER-A5b — vai ứng dụng, đặt TRƯỚC csdlMoi / mọi import dist (như app-webhook.test.mjs của OB-B1)
process.env.DB_SET_ROLE = 'oc_app';
const url = await csdlMoi('oc_t_cer_a5_h2');
let TMP, tenantId, L, Ports, Ev, A, SDK, H2, db, sql, runAction, runMigrations, PLATFORM_MIGRATIONS_DIR, withRequestContext;
const CONSUMER = 'mua-hang.accounting-intake'; // [2026-12-29 01:57 AM Johnny Chu - Chu Hoàng Anh] CER-A5b — consumer là subscriber của MODULE
/** Truy vấn kiểm bằng kết nối CHỦ BẢNG (vượt RLS có chủ ý: đếm toàn bảng), không qua pool của lõi (oc_app). */
const q = async (text, params = []) => { const c = new pg.Client({ connectionString: url }); await c.connect(); try { return (await c.query(text, params)).rows; } finally { await c.end(); } };

/** Module Mua hàng dạng Purchase (P0: duyệt ⇒ phát sự kiện qua outbox; kiểm nhà cung cấp qua masterdata.read). Chỉ dùng @bizcity/module-sdk công khai. */
function purchaseSource() {
  const src = path.join(TMP, 'src', 'mua-hang');
  mkdirSync(src, { recursive: true });
  writeFileSync(path.join(src, 'bizcity.module.json'), JSON.stringify({
    contract: 'bizcity_module@1', id: 'cer.mua-hang', kind: 'module', key: 'mua-hang', version: '0.1.0', label: 'Mua hàng (CER-A5 test)',
    description: 'Purchase-shaped test module for the H2 reference host (CER-A5).', owners: ['@lane-t'], standard: '^1.0',
    requires: { capabilities: ['accounting.intake', 'masterdata.read'] },
    ports: { requires: [{ name: 'accounting.intake', version: '^1' }, { name: 'masterdata.read', version: '^1' }] },
    actions: ['mua-hang.purchase.approve'],
  }, null, 2));
  writeFileSync(path.join(src, 'module.mjs'), `import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineModule, defineAction, defineSubscriber, subscriberPort, z, Errors, ACCOUNTING_INTAKE_PORT, MASTERDATA_READ_PORT, PURCHASE_APPROVED_EVENT, purchaseApprovedV1Schema, purchaseApprovedDedupeKey } from '@bizcity/module-sdk';
const manifest = JSON.parse(readFileSync(new URL('./bizcity.module.json', import.meta.url), 'utf8'));
const money = z.number().finite();
const approve = defineAction({ id: 'mua-hang.purchase.approve', title: 'Duyệt phiếu mua', permission: 'documents:write', effect: 'write', idempotency: 'required', sideEffects: ['documents'],
  input: z.object({ purchaseId: z.string().min(1).max(64), docVersion: z.number().int().min(1), partnerCode: z.string().min(1).max(64), branchCode: z.string().min(1).max(32).optional(),
    approvedAt: z.string(), totals: z.object({ beforeTax: money, tax: money, total: money }), lineCount: z.number().int().min(1).max(2000) }),
  output: z.object({ docKey: z.string(), eventId: z.string().nullable() }), expose: { http: { method: 'POST', path: '/api/v1/mua-hang/purchases/approve' } },
  async handler(ctx, input) {
    const partner = await ctx.port(MASTERDATA_READ_PORT).partner(input.partnerCode);
    if (!partner || !partner.active) throw Errors.validation('nhà cung cấp ' + input.partnerCode + ' không có trong danh mục');
    const data = purchaseApprovedV1Schema.parse({ docKey: 'mh:' + input.purchaseId, ...input });
    const eventId = await ctx.events.emit(PURCHASE_APPROVED_EVENT.type, data, { subject: data.docKey, version: PURCHASE_APPROVED_EVENT.version, dedupeKey: purchaseApprovedDedupeKey(data.docKey, data.docVersion) });
    return { docKey: data.docKey, eventId };
  } });
// CER-A5b: chính module gửi yêu cầu ghi sổ khi nhận sự kiện duyệt của mình — khoá idempotency = docKey@phiên bản; tài liệu tóm tắt một dòng (sự kiện chỉ mang mã và số).
const intake = defineSubscriber({ id: 'mua-hang.accounting-intake', module: 'mua-hang', on: [PURCHASE_APPROVED_EVENT.type],
  async handle(ctx, ev) {
    if (ev.version !== PURCHASE_APPROVED_EVENT.version) return;
    const d = purchaseApprovedV1Schema.parse(ev.data);
    const partner = await subscriberPort(ctx, MASTERDATA_READ_PORT).partner(d.partnerCode);
    const document = { docType: 'purchase', docKey: d.docKey, version: d.docVersion, branchCode: d.branchCode ?? 'MAIN', docNo: d.purchaseId, docDate: d.approvedAt.slice(0, 10),
      description: 'Purchase summary of ' + d.docKey + '@' + d.docVersion + ' (' + d.lineCount + ' line(s))',
      partner: { code: d.partnerCode, name: partner?.name ?? '', ...(partner?.taxCode ? { taxCode: partner.taxCode } : {}) },
      lines: [{ lineKey: 'total', amountBeforeTax: d.totals.beforeTax, taxAmount: d.totals.tax, taxCode: 'SUM' }], totals: d.totals };
    await subscriberPort(ctx, ACCOUNTING_INTAKE_PORT).request({ document, idempotencyKey: purchaseApprovedDedupeKey(d.docKey, d.docVersion),
      source: { module: PURCHASE_APPROVED_EVENT.source, docKey: d.docKey, version: d.docVersion } });
  } });
export default { ...defineModule({ manifest, actions: [approve], subscribers: [intake] }), dir: fileURLToPath(new URL('.', import.meta.url)) };
`);
  return src;
}
const deps = (host) => ({ artifacts: A, hashDir: A.hashModuleDir, host, appModules: async () => ({ modules: [] }),
  install: (mods, o) => L.installModules(mods, { ...o, connectionString: url }) });
/** Chạy trong ngữ cảnh một đơn vị (pool của lõi đặt bizcity.tenant_id ⇒ RLS mở đúng đơn vị đó). */
const inTenant = (fn, t = tenantId) => withRequestContext({ requestId: 'cer-a5b', correlationId: 'cer-a5b', tenantId: String(t) }, fn);
const regRow = async (key) => (await q('SELECT version, build_hash, status FROM module_registry WHERE key = $1', [key]))[0];
const intakeRows = async () => Number((await q('SELECT count(*) n FROM h2_intake_request WHERE tenant_id = $1::bigint', [tenantId]))[0].n);
const outboxRows = async () => Number((await q("SELECT count(*) n FROM event_outbox WHERE tenant_id = $1::bigint AND type = 'mua-hang.purchase.approved'", [tenantId]))[0].n);

before(async () => {
  if (skip) return;
  TMP = mkdtempSync(path.join(HERE, '.tmp-a5-'));
  L = await import('@bizcity/platform/core/module-lifecycle');
  Ports = await import('@bizcity/platform/core/ports');
  Ev = await import('@bizcity/platform/core/events');
  ({ runAction } = await import('@bizcity/platform/core/actions'));
  ({ runMigrations } = await import('@bizcity/platform/db/migrate'));
  ({ PLATFORM_MIGRATIONS_DIR } = await import('@bizcity/platform/db/paths'));
  ({ db } = await import('@bizcity/platform/db/client'));
  ({ withRequestContext } = await import('@bizcity/platform/core/request-context'));
  A = await import('@bizcity/module-sdk/artifacts');
  SDK = await import('@bizcity/module-sdk');
  ({ sql } = SDK);
  H2 = await import('../../../examples/h2-reference-host/host.mjs');
  await runMigrations(() => {}, { connectionString: url, sources: [{ name: 'core', dir: PLATFORM_MIGRATIONS_DIR }, ...H2.H2_MIGRATIONS] });
  await q('GRANT SELECT, INSERT, UPDATE, DELETE ON h2_intake_request, h2_masterdata TO oc_app; GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO oc_app'); // bảng của host tạo sau csdlMoi — host tự cấp cho vai ứng dụng
  tenantId = await themDonVi(url, 'h2-ref');
  await inTenant(() => H2.seedMasterdata(db, tenantId, [
    { kind: 'partner', code: 'NCC01', name: 'Nhà cung cấp mẫu', taxCode: '0100000001' },
    { kind: 'branch', code: 'MAIN', name: 'Chi nhánh chính' },
    { kind: 'product', code: 'SP01', name: 'Hàng mẫu', unit: 'cái' },
  ]));
});
after(async () => { L?.resetModules(); Ports?.clearPorts(); if (TMP) rmSync(TMP, { recursive: true, force: true }); await db?.destroy(); });

test('CER-A5: một gói Mua hàng (băm D) — host thiếu intake từ chối; H2 cài cùng D; duyệt ⇒ giao một lần, một biên nhận; phát lại ⇒ duplicate', { skip, timeout: 600_000 }, async () => {
  // CER-A5b: pool của lõi chạy dưới vai ứng dụng thật, không superuser
  assert.equal((await inTenant(() => sql`SELECT current_user AS u`.execute(db))).rows[0].u, 'oc_app');
  // ① đóng gói MỘT lần ⇒ D
  const pack = packModule(purchaseSource(), { out: path.join(TMP, 'pack'), sourceCommit: 'a'.repeat(40) });
  assert.deepEqual(pack.errors, []);
  const D = pack.artifact.sha256;
  assert.match(D, /^sha256:[0-9a-f]{64}$/);

  // ② host thiếu accounting.intake (chỉ masterdata.read) ⇒ CÙNG gói D bị từ chối theo host dẫn xuất; không thư mục, không lock, không sổ module
  Ports.clearPorts();
  const hostNo = H2.startH2({ intake: false });
  assert.deepEqual(hostNo.ports, ['masterdata.read']);
  const NOAPP = path.join(TMP, 'h2-no-intake'); mkdirSync(NOAPP, { recursive: true });
  const refused = await installArtifact({ appDir: NOAPP, target: pack.out, by: 'cer-a5', policy: 'production' }, deps(hostNo));
  assert.equal(refused.artifact.sha256, D, 'cùng gói D');
  assert.ok(refused.errors.some((e) => /mua-hang: .*accounting\.intake/.test(e)), refused.errors.join(' | '));
  assert.equal(existsSync(path.join(NOAPP, 'modules', 'mua-hang')), false);
  assert.equal(A.readArtifactLock(NOAPP).modules.length, 0);
  assert.equal(await regRow('mua-hang'), undefined);

  // ③ H2 đủ cổng ⇒ cài CÙNG gói D: build_hash = lock = băm thư mục = D
  Ports.clearPorts();
  const host = H2.startH2();
  assert.deepEqual([...host.ports].sort(), ['accounting.intake', 'masterdata.read']);
  const APP = path.join(TMP, 'h2'); mkdirSync(APP, { recursive: true });
  const ok = await installArtifact({ appDir: APP, target: pack.out, by: 'cer-a5', policy: 'production' }, deps(host));
  assert.deepEqual(ok.errors, []); assert.deepEqual(ok.installed, ['mua-hang']); assert.deepEqual(ok.degraded, []);
  assert.equal(ok.artifact.sha256, D);
  assert.equal((await regRow('mua-hang')).build_hash, D, 'module_registry.build_hash = D');
  assert.equal(A.readArtifactLock(APP).modules.find((m) => m.key === 'mua-hang').sha256, D, 'lock = D');
  assert.equal(A.hashModuleDir(path.join(APP, 'modules', 'mua-hang')), D, 'thư mục cài = D');

  // ④ khởi động như app: nạp gói đã cài (kiểm băm) ⇒ duyệt phiếu
  const { loaded } = await A.loadModuleArtifacts({ appDir: APP });
  const mod = loaded.find((m) => m.manifest.key === 'mua-hang');
  assert.ok(mod, 'gói nạp được');
  const approve = mod.actions.find((a) => a.id === 'mua-hang.purchase.approve');
  // [2026-12-29 01:57 AM Johnny Chu - Chu Hoàng Anh] CER-A5b — subscriber của MODULE (như lúc app khởi động); host H2 không đăng ký subscriber nào
  assert.deepEqual(mod.subscribers.map((x) => x.id), [CONSUMER]);
  Ev.registerSubscribers(mod.subscribers);
  assert.equal(Ev.listSubscribers().some((x) => x.id.startsWith('h2-host.')), false, 'H2 chỉ cấp cổng');
  const auth = nguoi(tenantId, 1, 'documents:write');
  const input = { purchaseId: 'PO-0001', docVersion: 1, partnerCode: 'NCC01', approvedAt: '2026-12-28T20:00:00+07:00', totals: { beforeTax: 100000, tax: 10000, total: 110000 }, lineCount: 2 };
  const r1 = await runAction(approve, input, { auth, requestId: 'req-a5-1', idempotencyKey: 'mh-po-0001-approve-1' });
  assert.equal(r1.data.docKey, 'mh:PO-0001'); assert.ok(r1.data.eventId, 'sự kiện đã phát');
  // nhà cung cấp không có trong danh mục (masterdata.read của H2) ⇒ từ chối, không phát
  await assert.rejects(runAction(approve, { ...input, purchaseId: 'PO-0002', partnerCode: 'NCC99' }, { auth, requestId: 'req-a5-x', idempotencyKey: 'mh-po-0002-approve-1' }), (e) => e.code === 'VALIDATION_ERROR');
  assert.equal(await outboxRows(), 1);

  // ⑤ giao: mua-hang.purchase.approved@1 tới subscriber của module đúng MỘT lần ⇒ MỘT biên nhận intake (cổng của H2, đúng đơn vị của sự kiện)
  const d1 = await Ev.dispatchOnce({ consumers: [CONSUMER], tenantId });
  assert.equal(d1.done, 1); assert.equal(d1.failed, 0);
  const ev = await q(`SELECT o.type, o.version, o.dedupe_key, d.status, d.attempts FROM event_outbox o JOIN event_deliveries d ON d.event_id = o.id
    WHERE o.tenant_id = $1::bigint AND d.consumer = $2`, [tenantId, CONSUMER]);
  assert.deepEqual(ev, [{ type: 'mua-hang.purchase.approved', version: 1, dedupe_key: 'mh:PO-0001@1', status: 'done', attempts: 1 }]);
  const receipts = await q("SELECT request_id, idempotency_key, doc_key, source_module, source_version, document->>'docType' AS doc_type FROM h2_intake_request WHERE tenant_id = $1::bigint", [tenantId]);
  assert.equal(receipts.length, 1);
  assert.deepEqual({ ...receipts[0], request_id: undefined }, { request_id: undefined, idempotency_key: 'mh:PO-0001@1', doc_key: 'mh:PO-0001', source_module: 'mua-hang', source_version: '1', doc_type: 'purchase' });
  const firstRequest = receipts[0].request_id;

  // ⑥ phát lại không sinh biên nhận thứ hai
  //   a. gửi lặp cùng Idempotency-Key ⇒ action trả lại kết quả cũ
  const r2 = await runAction(approve, input, { auth, requestId: 'req-a5-2', idempotencyKey: 'mh-po-0001-approve-1' });
  assert.equal(r2.meta.idempotency, 'replayed');
  //   b. duyệt lại cùng phiên bản bằng khoá khác ⇒ outbox chặn theo docKey@phiên bản (eventId null)
  const r3 = await runAction(approve, input, { auth, requestId: 'req-a5-3', idempotencyKey: 'mh-po-0001-approve-2' });
  assert.equal(r3.data.eventId, null);
  assert.equal(await outboxRows(), 1);
  //   c. giao lại việc đã xử lý ⇒ dispatcher báo duplicate, handler không chạy
  await q("UPDATE event_deliveries SET status = 'pending', next_at = now() WHERE consumer = $1", [CONSUMER]);
  const d2 = await Ev.dispatchOnce({ consumers: [CONSUMER], tenantId });
  assert.equal(d2.duplicate, 1); assert.equal(d2.done, 0);
  //   d. mất dấu đã xử lý (consumed_at) ⇒ handler chạy lại ⇒ intake trả duplicate, vẫn MỘT biên nhận
  await q("UPDATE event_deliveries SET status = 'pending', next_at = now(), consumed_at = NULL WHERE consumer = $1", [CONSUMER]);
  const d3 = await Ev.dispatchOnce({ consumers: [CONSUMER], tenantId });
  assert.equal(d3.done, 1);
  assert.equal(await intakeRows(), 1, 'giao lại ⇒ không có biên nhận thứ hai');
  //   e. gọi thẳng cổng với cùng khoá ⇒ status duplicate, requestId của lần đầu
  const doc = (await q('SELECT document FROM h2_intake_request WHERE request_id = $1', [firstRequest]))[0].document;
  const again = await inTenant(() => Ports.resolvePort(SDK.ACCOUNTING_INTAKE_PORT, { tx: db, auth: undefined, tenantId, actionId: 'mua-hang.intake.check', effect: 'write', dryRun: false })
    .request({ document: doc, idempotencyKey: 'mh:PO-0001@1', source: { module: 'mua-hang', docKey: 'mh:PO-0001', version: 1 } }));
  assert.deepEqual(again, { status: 'duplicate', requestId: firstRequest, docKey: 'mh:PO-0001' });
  assert.equal(await intakeRows(), 1);
  //   f. cài lại cùng gói D ⇒ unchanged, D giữ nguyên
  const re = await installArtifact({ appDir: APP, target: pack.out, by: 'cer-a5', policy: 'production' }, deps(H2.startH2()));
  assert.deepEqual(re.errors, []); assert.ok(re.unchanged.includes('mua-hang'));
  assert.equal((await regRow('mua-hang')).build_hash, D);
  assert.equal(await outboxRows(), 1, 'cài lại không phát sự kiện'); // [2026-12-29 01:57 AM Johnny Chu - Chu Hoàng Anh] CER-A5b
  // phiên bản mới của phiếu ⇒ sự kiện mới ⇒ biên nhận mới (khoá khác) — idempotency theo docKey@phiên bản, không nuốt việc thật
  await runAction(approve, { ...input, docVersion: 2 }, { auth, requestId: 'req-a5-4', idempotencyKey: 'mh-po-0001-approve-v2' });
  assert.equal((await Ev.dispatchOnce({ consumers: [CONSUMER], tenantId })).done, 1);
  assert.equal(await intakeRows(), 2);
  // [2026-12-29 01:57 AM Johnny Chu - Chu Hoàng Anh] CER-A5b — subscriber chạy ĐÚNG đơn vị của sự kiện (RLS đóng khi thiếu đơn vị): đơn vị B duyệt cùng mã phiếu ⇒ biên nhận riêng của B, A không đổi
  const tenantB = await themDonVi(url, 'h2-ref-b');
  await inTenant(() => H2.seedMasterdata(db, tenantB, [{ kind: 'partner', code: 'NCC01', name: 'Nhà cung cấp B' }]), tenantB);
  await runAction(approve, input, { auth: nguoi(tenantB, 2, 'documents:write'), requestId: 'req-a5-b', idempotencyKey: 'mh-po-0001-approve-b' });
  assert.equal((await Ev.dispatchOnce({ consumers: [CONSUMER], tenantId: tenantB })).done, 1);
  const byTenant = await q("SELECT tenant_id::text t, count(*)::int n, min(idempotency_key) k FROM h2_intake_request GROUP BY tenant_id ORDER BY tenant_id");
  assert.deepEqual(byTenant, [{ t: String(tenantId), n: 2, k: 'mh:PO-0001@1' }, { t: String(tenantB), n: 1, k: 'mh:PO-0001@1' }]);
  assert.equal(Number((await q("SELECT count(*) n FROM event_deliveries WHERE consumer = $1 AND status <> 'done'", [CONSUMER]))[0].n), 0, 'mọi việc giao xong, không dead');
  // RLS đóng khi thiếu đơn vị: cùng bảng, qua pool của lõi KHÔNG có đơn vị ⇒ 0 dòng; có đơn vị A ⇒ chỉ dòng của A
  assert.equal(Number((await sql`SELECT count(*) n FROM h2_intake_request`.execute(db)).rows[0].n), 0);
  assert.equal(Number((await inTenant(() => sql`SELECT count(*) n FROM h2_intake_request`.execute(db))).rows[0].n), 2);
});
