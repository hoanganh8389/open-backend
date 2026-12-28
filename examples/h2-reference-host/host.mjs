// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-28 08:14 PM Johnny Chu - Chu Hoàng Anh] CER-A5 (PHASE-009 doc 62 §5 H2, doc 63) — H2 reference host: một host TỐI THIỂU dựng chỉ từ gói lõi công khai
//   (@bizcity/platform, @bizcity/contracts qua core.mjs), cấp hai cổng mẫu `accounting.intake` và `masterdata.read` cho module Mua hàng đóng gói (CER-L1).
//   Đây là host THAM CHIẾU để chứng minh cùng một gói cài được trên host khác — KHÔNG phải thẩm quyền kế toán: intake chỉ GHI NHẬN yêu cầu (bảng
//   h2_intake_request, khoá idempotency mỗi đơn vị một dòng ⇒ gửi lại ⇒ `duplicate`), không hạch toán, không có sổ cái. Thẩm quyền kế toán là H1 (open-ketoan).
//   Cầu outbox → intake nằm ở HOST (wiring), vì SubscriberContext của lõi chưa có `ctx.port` — module không được gọi cổng từ subscriber (yêu cầu gửi OB-L3).
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { core, fromCore } from './core.mjs';

const { providePort, resolvePort } = await import(core('platform/dist/core/ports.js'));
const { defineSubscriber, registerSubscribers } = await import(core('platform/dist/core/events.js'));
const { hostDescription } = await import(core('platform/dist/core/host-description.js'));
const { Errors } = await import(core('platform/dist/core/errors.js'));
const C = await import(core('contracts/dist/index.js'));
const { sql } = await fromCore('kysely');

const here = path.dirname(fileURLToPath(import.meta.url));
/** Migration của H2 (bảng của host). Áp cùng migration lõi: runMigrations({ sources: [core, ...H2_MIGRATIONS] }) hoặc `migrate({ migrations: H2_MIGRATIONS })`. */
export const H2_MIGRATIONS = [{ name: 'h2-reference-host', dir: path.join(here, 'migrations') }];
/** Chi nhánh mặc định khi sự kiện không mang branchCode. */
export const H2_DEFAULT_BRANCH = 'MAIN';
const CODE_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

/** `accounting.intake` mẫu: kiểm chứng từ theo ingestDocumentSchema (sai ⇒ từ chối), ghi một yêu cầu mỗi khoá idempotency, gửi lại ⇒ duplicate (requestId đầu). */
export function h2Intake(call) {
  return {
    async request(input) {
      const doc = C.ingestDocumentSchema.parse(input?.document);
      const key = String(input?.idempotencyKey ?? '');
      if (!key || key.length > 200) throw Errors.validation('accounting.intake: idempotencyKey bắt buộc (1–200 ký tự)');
      const source = input?.source ?? {};
      const prevOf = async () => (await sql`SELECT request_id, doc_key FROM h2_intake_request WHERE tenant_id = ${call.tenantId}::bigint AND idempotency_key = ${key}`.execute(call.tx)).rows[0];
      if (call.dryRun) {
        const prev = await prevOf();
        return prev ? { status: 'duplicate', requestId: prev.request_id, docKey: prev.doc_key } : { status: 'accepted', requestId: 'dry-run', docKey: doc.docKey };
      }
      const requestId = `h2r_${randomUUID()}`;
      const ins = await sql`INSERT INTO h2_intake_request (tenant_id, request_id, idempotency_key, doc_key, source_module, source_version, document)
        VALUES (${call.tenantId}::bigint, ${requestId}, ${key}, ${doc.docKey}, ${String(source.module ?? '')}, ${String(source.version ?? '')}, ${JSON.stringify(doc)}::jsonb)
        ON CONFLICT (tenant_id, idempotency_key) DO NOTHING RETURNING request_id`.execute(call.tx);
      if (ins.rows[0]) return { status: 'accepted', requestId, docKey: doc.docKey };
      const prev = await prevOf();
      if (prev.doc_key !== doc.docKey) throw Errors.conflict(`accounting.intake: khoá ${key} đã dùng cho ${prev.doc_key}, không nhận cho ${doc.docKey}`);
      return { status: 'duplicate', requestId: prev.request_id, docKey: prev.doc_key };
    },
  };
}

/** `masterdata.read` mẫu: đọc bảng h2_masterdata của đơn vị (host gieo dữ liệu); không có ⇒ null. */
export function h2Masterdata(call) {
  const read = (kind) => async (code) => {
    if (typeof code !== 'string' || !CODE_RE.test(code)) return null;
    const r = (await sql`SELECT code, name, tax_code, unit, active FROM h2_masterdata WHERE tenant_id = ${call.tenantId}::bigint AND kind = ${kind} AND code = ${code}`.execute(call.tx)).rows[0];
    return r ? { code: r.code, name: r.name, ...(r.tax_code ? { taxCode: r.tax_code } : {}), ...(r.unit ? { unit: r.unit } : {}), active: r.active } : null;
  };
  return { partner: read('partner'), product: read('product'), branch: read('branch') };
}

/** Gieo danh mục mẫu cho một đơn vị (chạy lại được). rows: [{ kind, code, name, taxCode?, unit?, active? }]. */
export async function seedMasterdata(tx, tenantId, rows) {
  for (const r of rows) {
    await sql`INSERT INTO h2_masterdata (tenant_id, kind, code, name, tax_code, unit, active)
      VALUES (${tenantId}::bigint, ${r.kind}, ${r.code}, ${r.name}, ${r.taxCode ?? null}, ${r.unit ?? null}, ${r.active ?? true})
      ON CONFLICT (tenant_id, kind, code) DO UPDATE SET name = EXCLUDED.name, tax_code = EXCLUDED.tax_code, unit = EXCLUDED.unit, active = EXCLUDED.active`.execute(tx);
  }
}

/**
 * Cầu outbox → intake (wiring của host): nhận `mua-hang.purchase.approved@1` (chỉ mã và số), dựng chứng từ mua TÓM TẮT (một dòng tổng — H2 không có dòng hàng,
 * không phải chứng từ kế toán thật), gửi `accounting.intake` với khoá idempotency = dedupeKey của sự kiện (docKey@phiên bản). Giao lại ⇒ intake trả duplicate.
 */
export const h2IntakeBridge = defineSubscriber({
  id: 'h2-host.accounting-intake', module: 'h2-host', on: [C.PURCHASE_APPROVED_EVENT.type],
  async handle(ctx, ev) {
    if (ev.version !== C.PURCHASE_APPROVED_EVENT.version) return;
    const d = C.purchaseApprovedV1Schema.parse(ev.data);
    const call = { tx: ctx.tx, auth: undefined, tenantId: ctx.tenantId, actionId: 'h2-host.intake.bridge', effect: 'write', dryRun: false };
    const partner = await resolvePort(C.MASTERDATA_READ_PORT, { ...call, effect: 'read' }).partner(d.partnerCode).catch(() => null);
    const document = {
      docType: 'purchase', docKey: d.docKey, version: d.docVersion, branchCode: d.branchCode ?? H2_DEFAULT_BRANCH, docNo: d.purchaseId, docDate: d.approvedAt.slice(0, 10),
      description: `H2 reference summary of ${d.docKey}@${d.docVersion} (${d.lineCount} line(s))`,
      partner: { code: d.partnerCode, name: partner?.name ?? '', ...(partner?.taxCode ? { taxCode: partner.taxCode } : {}) },
      lines: [{ lineKey: 'total', amountBeforeTax: d.totals.beforeTax, taxAmount: d.totals.tax, taxCode: 'H2-SUM' }],
      totals: d.totals,
    };
    await resolvePort(C.ACCOUNTING_INTAKE_PORT, call).request({
      document, idempotencyKey: C.purchaseApprovedDedupeKey(d.docKey, d.docVersion), source: { module: C.PURCHASE_APPROVED_EVENT.source, docKey: d.docKey, version: d.docVersion },
    });
  },
});

/**
 * Khởi động phần host của H2: gắn cổng (mặc định cả hai) + cầu outbox → intake; trả host DẪN XUẤT (hostDescription của lõi) để truyền vào installModules.
 * `{ intake: false }` ⇒ host không có accounting.intake (dùng để chứng minh cùng gói bị từ chối).
 */
export function startH2({ intake = true, masterdata = true } = {}) {
  if (masterdata) providePort(C.MASTERDATA_READ_PORT, h2Masterdata);
  if (intake) { providePort(C.ACCOUNTING_INTAKE_PORT, h2Intake); registerSubscribers([h2IntakeBridge]); }
  return hostDescription();
}
