// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-28 08:14 PM Johnny Chu - Chu Hoàng Anh] CER-A5 (PHASE-009 doc 62 §5 H2, doc 63) — H2 reference host: một host TỐI THIỂU dựng chỉ từ gói lõi công khai
//   (@bizcity/platform, @bizcity/contracts qua core.mjs), cấp hai cổng mẫu `accounting.intake` và `masterdata.read` cho module Mua hàng đóng gói (CER-L1).
//   Đây là host THAM CHIẾU để chứng minh cùng một gói cài được trên host khác — KHÔNG phải thẩm quyền kế toán: intake chỉ GHI NHẬN yêu cầu (bảng
//   h2_intake_request, khoá idempotency mỗi đơn vị một dòng ⇒ gửi lại ⇒ `duplicate`), không hạch toán, không có sổ cái. Thẩm quyền kế toán là H1 (open-ketoan).
//   Cầu outbox → intake nằm ở HOST (wiring), vì SubscriberContext của lõi chưa có `ctx.port` — module không được gọi cổng từ subscriber (yêu cầu gửi OB-L3).
// [2026-12-29 01:57 AM Johnny Chu - Chu Hoàng Anh] CER-A5b — lõi đã có ctx.port cho subscriber (#1102, subscriberPort): cầu outbox → intake DỜI vào subscriber của chính module (mua-hang.accounting-intake);
//   H2 chỉ còn CẤP hai cổng. Bỏ h2IntakeBridge.
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { core, fromCore } from './core.mjs';

const { definePort, providePort } = await import(core('platform/dist/core/ports.js'));
const { hostDescription } = await import(core('platform/dist/core/host-description.js'));
const { Errors } = await import(core('platform/dist/core/errors.js'));
const { registerModuleSettings } = await import(core('platform/dist/core/settings.js'));
const C = await import(core('contracts/dist/index.js'));
const { sql } = await fromCore('kysely');

const here = path.dirname(fileURLToPath(import.meta.url));
/** Migration của H2 (bảng của host). Áp cùng migration lõi: runMigrations({ sources: [core, ...H2_MIGRATIONS] }) hoặc `migrate({ migrations: H2_MIGRATIONS })`. */
export const H2_MIGRATIONS = [{ name: 'h2-reference-host', dir: path.join(here, 'migrations') }];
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

// [2026-12-31 05:47 PM Johnny Chu - Chu Hoàng Anh] APR100 C1 — cổng `approval` mẫu cho module nhân sự. Lõi chưa có hợp đồng cổng này nên khoá khai theo tên ở đây.
const APPROVAL_PORT = definePort('approval');
/** `approval` mẫu: H2 không phát hành chính sách cấp duyệt ⇒ levels trả null (module dùng số cấp ở cài đặt của nó). Không có khung quy trình ⇒ flow từ chối, không trả trạng thái giả. */
export function h2Approval() {
  return { levels: async () => null, flow: async () => { throw Errors.capabilityMissing('port:approval.flow'); } };
}

/** Gộp khoá cấu hình của module đã cài (settings.registry.json trong gói) vào sổ khoá — việc của host lúc khởi động, bộ cài của lõi chưa làm. */
export function registerInstalledSettings(mod) {
  const file = path.join(mod.dir, 'settings.registry.json');
  if (existsSync(file)) registerModuleSettings(mod.manifest.key, JSON.parse(readFileSync(file, 'utf8')).settings, mod.manifest.settings ?? []);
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
 * Khởi động phần host của H2: CHỈ gắn cổng (mặc định cả hai) — subscriber của module tự gọi cổng qua subscriberPort (CER-A5b); trả host DẪN XUẤT (hostDescription của lõi) để truyền vào installModules.
 * `{ approval: true }` ⇒ thêm cổng `approval` mẫu (module nhân sự cần).
 * `{ intake: false }` ⇒ host không có accounting.intake (dùng để chứng minh cùng gói bị từ chối).
 */
export function startH2({ intake = true, masterdata = true, approval = false } = {}) {
  if (masterdata) providePort(C.MASTERDATA_READ_PORT, h2Masterdata);
  // [2026-12-29 01:57 AM Johnny Chu - Chu Hoàng Anh] CER-A5b — chỉ cấp cổng
  if (intake) providePort(C.ACCOUNTING_INTAKE_PORT, h2Intake);
  if (approval) providePort(APPROVAL_PORT, h2Approval);
  return hostDescription();
}
