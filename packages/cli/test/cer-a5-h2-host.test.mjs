// [2026-12-28 08:14 PM Johnny Chu - Chu Hoàng Anh] CER-A5 (PHASE-009 doc 62 §5 H2 / §6, doc 63 A5) — H2 reference host đầu – cuối trên Postgres thật:
//   đóng MỘT gói Mua hàng (dạng Purchase, chỉ SDK công khai) ⇒ băm D · host thiếu `accounting.intake` (host dẫn xuất) từ chối CÙNG gói D, không ghi gì ·
//   H2 đủ cổng cài CÙNG gói D (build_hash = lock = băm thư mục = D) · duyệt phiếu ⇒ `mua-hang.purchase.approved@1` giao MỘT lần ⇒ MỘT biên nhận intake ·
//   gửi lặp / phát lại / giao lại / cài lại ⇒ không có biên nhận thứ hai (intake trả `duplicate`, requestId đầu).
//   Bằng chứng tính di động (PM): cùng D ở mọi bước TRONG H2 — không nói gì về H1 (open-ketoan) / H3 (open-kiot): hai host đó còn là yêu cầu.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { csdlMoi, skip, themDonVi, nguoi } from '../../platform/test/_csdl.mjs';
import { packModule } from '../src/module-pack.mjs';
import { installArtifact } from '../src/module-install-artifact.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const url = await csdlMoi('oc_t_cer_a5_h2');
let TMP, tenantId, L, Ports, Ev, A, SDK, H2, db, sql, runAction, runMigrations, PLATFORM_MIGRATIONS_DIR;
const CONSUMER = 'h2-host.accounting-intake';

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
import { defineModule, defineAction, z, Errors, MASTERDATA_READ_PORT, PURCHASE_APPROVED_EVENT, purchaseApprovedV1Schema, purchaseApprovedDedupeKey } from '@bizcity/module-sdk';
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
export default { ...defineModule({ manifest, actions: [approve] }), dir: fileURLToPath(new URL('.', import.meta.url)) };
`);
  return src;
}
const deps = (host) => ({ artifacts: A, hashDir: A.hashModuleDir, host, appModules: async () => ({ modules: [] }),
  install: (mods, o) => L.installModules(mods, { ...o, connectionString: url }) });
const regRow = async (key) => (await sql`SELECT version, build_hash, status FROM module_registry WHERE key = ${key}`.execute(db)).rows[0];
const count = async (q) => Number((await q.execute(db)).rows[0].n);
const intakeRows = () => count(sql`SELECT count(*) n FROM h2_intake_request WHERE tenant_id = ${tenantId}::bigint`);
const outboxRows = () => count(sql`SELECT count(*) n FROM event_outbox WHERE tenant_id = ${tenantId}::bigint AND type = 'mua-hang.purchase.approved'`);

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
  A = await import('@bizcity/module-sdk/artifacts');
  SDK = await import('@bizcity/module-sdk');
  ({ sql } = SDK);
  H2 = await import('../../../examples/h2-reference-host/host.mjs');
  await runMigrations(() => {}, { sources: [{ name: 'core', dir: PLATFORM_MIGRATIONS_DIR }, ...H2.H2_MIGRATIONS] });
  tenantId = await themDonVi(url, 'h2-ref');
  await H2.seedMasterdata(db, tenantId, [
    { kind: 'partner', code: 'NCC01', name: 'Nhà cung cấp mẫu', taxCode: '0100000001' },
    { kind: 'branch', code: 'MAIN', name: 'Chi nhánh chính' },
    { kind: 'product', code: 'SP01', name: 'Hàng mẫu', unit: 'cái' },
  ]);
});
after(async () => { L?.resetModules(); Ports?.clearPorts(); if (TMP) rmSync(TMP, { recursive: true, force: true }); await db?.destroy(); });

test('CER-A5: một gói Mua hàng (băm D) — host thiếu intake từ chối; H2 cài cùng D; duyệt ⇒ giao một lần, một biên nhận; phát lại ⇒ duplicate', { skip, timeout: 600_000 }, async () => {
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
  const auth = nguoi(tenantId, 1, 'documents:write');
  const input = { purchaseId: 'PO-0001', docVersion: 1, partnerCode: 'NCC01', approvedAt: '2026-12-28T20:00:00+07:00', totals: { beforeTax: 100000, tax: 10000, total: 110000 }, lineCount: 2 };
  const r1 = await runAction(approve, input, { auth, requestId: 'req-a5-1', idempotencyKey: 'mh-po-0001-approve-1' });
  assert.equal(r1.data.docKey, 'mh:PO-0001'); assert.ok(r1.data.eventId, 'sự kiện đã phát');
  // nhà cung cấp không có trong danh mục (masterdata.read của H2) ⇒ từ chối, không phát
  await assert.rejects(runAction(approve, { ...input, purchaseId: 'PO-0002', partnerCode: 'NCC99' }, { auth, requestId: 'req-a5-x', idempotencyKey: 'mh-po-0002-approve-1' }), (e) => e.code === 'VALIDATION_ERROR');
  assert.equal(await outboxRows(), 1);

  // ⑤ giao: mua-hang.purchase.approved@1 tới cầu của H2 đúng MỘT lần ⇒ MỘT biên nhận intake
  const d1 = await Ev.dispatchOnce({ consumers: [CONSUMER], tenantId });
  assert.equal(d1.done, 1); assert.equal(d1.failed, 0);
  const ev = (await sql`SELECT o.type, o.version, o.dedupe_key, d.status, d.attempts FROM event_outbox o JOIN event_deliveries d ON d.event_id = o.id
    WHERE o.tenant_id = ${tenantId}::bigint AND d.consumer = ${CONSUMER}`.execute(db)).rows;
  assert.deepEqual(ev, [{ type: 'mua-hang.purchase.approved', version: 1, dedupe_key: 'mh:PO-0001@1', status: 'done', attempts: 1 }]);
  const receipts = (await sql`SELECT request_id, idempotency_key, doc_key, source_module, source_version, document->>'docType' AS doc_type FROM h2_intake_request WHERE tenant_id = ${tenantId}::bigint`.execute(db)).rows;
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
  await sql`UPDATE event_deliveries SET status = 'pending', next_at = now() WHERE consumer = ${CONSUMER}`.execute(db);
  const d2 = await Ev.dispatchOnce({ consumers: [CONSUMER], tenantId });
  assert.equal(d2.duplicate, 1); assert.equal(d2.done, 0);
  //   d. mất dấu đã xử lý (consumed_at) ⇒ handler chạy lại ⇒ intake trả duplicate, vẫn MỘT biên nhận
  await sql`UPDATE event_deliveries SET status = 'pending', next_at = now(), consumed_at = NULL WHERE consumer = ${CONSUMER}`.execute(db);
  const d3 = await Ev.dispatchOnce({ consumers: [CONSUMER], tenantId });
  assert.equal(d3.done, 1);
  assert.equal(await intakeRows(), 1, 'giao lại ⇒ không có biên nhận thứ hai');
  //   e. gọi thẳng cổng với cùng khoá ⇒ status duplicate, requestId của lần đầu
  const doc = (await sql`SELECT document FROM h2_intake_request WHERE request_id = ${firstRequest}`.execute(db)).rows[0].document;
  const again = await Ports.resolvePort(SDK.ACCOUNTING_INTAKE_PORT, { tx: db, auth: undefined, tenantId, actionId: 'h2-host.intake.check', effect: 'write', dryRun: false })
    .request({ document: doc, idempotencyKey: 'mh:PO-0001@1', source: { module: 'mua-hang', docKey: 'mh:PO-0001', version: 1 } });
  assert.deepEqual(again, { status: 'duplicate', requestId: firstRequest, docKey: 'mh:PO-0001' });
  assert.equal(await intakeRows(), 1);
  //   f. cài lại cùng gói D ⇒ unchanged, D giữ nguyên
  const re = await installArtifact({ appDir: APP, target: pack.out, by: 'cer-a5', policy: 'production' }, deps(H2.startH2()));
  assert.deepEqual(re.errors, []); assert.ok(re.unchanged.includes('mua-hang'));
  assert.equal((await regRow('mua-hang')).build_hash, D);
  // phiên bản mới của phiếu ⇒ sự kiện mới ⇒ biên nhận mới (khoá khác) — idempotency theo docKey@phiên bản, không nuốt việc thật
  await runAction(approve, { ...input, docVersion: 2 }, { auth, requestId: 'req-a5-4', idempotencyKey: 'mh-po-0001-approve-v2' });
  assert.equal((await Ev.dispatchOnce({ consumers: [CONSUMER], tenantId })).done, 1);
  assert.equal(await intakeRows(), 2);
});
