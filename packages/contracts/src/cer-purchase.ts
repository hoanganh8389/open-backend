// @bizcity-layer P contracts
// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-28 07:29 PM Johnny Chu - Chu Hoàng Anh] CER-L1 (PHASE-009 doc 62 §7 mục 4–5, Q009-23) — mặt hợp đồng của module Mua hàng di động (P0 = chỉ intake):
//   cổng `accounting.intake` (Mua hàng GỬI phiếu đã duyệt sang kế toán; Mua hàng KHÔNG BAO GIỜ ghi sổ — định khoản là việc của host kế toán),
//   cổng `masterdata.read` (chỉ đọc nhà cung cấp / hàng / chi nhánh), sự kiện có phiên bản `mua-hang.purchase.approved@1` (dedupeKey = docKey `mh:<id>` + phiên bản phiếu).
//   Khoá cổng là `PortKey` thuần (cùng hình với definePort của lõi) để module và host dùng chung một tên, không có sổ cổng thứ hai.
import { z } from 'zod';
import type { IngestDocument } from './documents.js';

/** Structural port key, same shape as the core `PortKey<T>` (`definePort`), so `ctx.port(KEY)` / `providePort(KEY, …)` type-check. */
export interface ContractPortKey<N extends string, T> { readonly name: N; readonly __type?: T }

/**
 * Result of handing a document to accounting: `accepted` (queued for posting by the accounting host) or `duplicate` (same idempotency key seen before;
 * the first request id is returned). Neither means the ledger was written by the caller.
 * @bizcity-role CTR INT
 */
export interface AccountingIntakeReceipt { status: 'accepted' | 'duplicate'; requestId: string; docKey: string }
/**
 * Port `accounting.intake`: a module (Purchase) hands an approved business document to the accounting host as an intake REQUEST. The caller never posts
 * ledger entries; the accounting host validates, posts, and later reverses on correction. Idempotent per `idempotencyKey`.
 * @bizcity-role CTR INT
 */
export interface AccountingIntakePort {
  request(input: {
    document: IngestDocument;
    /** Same key ⇒ same result, never a second posting (use the event dedupeKey, e.g. `mh:<id>@<version>`). */
    idempotencyKey: string;
    /** Module and document version that sent it, for the audit trail only. */
    source: { module: string; docKey: string; version: number };
  }): Promise<AccountingIntakeReceipt>;
}
/** A read-only master-data record: stable code + display name (+ optional tax code / unit). */
export interface MasterdataRecord { code: string; name: string; taxCode?: string; unit?: string; active: boolean }
/**
 * Port `masterdata.read`: read-only lookup of partners (suppliers), products and branches by code. Returns `null` for an unknown code. No write method.
 * @bizcity-role CTR INT
 */
export interface MasterdataReadPort {
  partner(code: string): Promise<MasterdataRecord | null>;
  product(code: string): Promise<MasterdataRecord | null>;
  branch(code: string): Promise<MasterdataRecord | null>;
}

/**
 * Port key of `accounting.intake` (provided by the accounting host, required by Purchase).
 * @bizcity-role CTR INT
 */
export const ACCOUNTING_INTAKE_PORT: ContractPortKey<'accounting.intake', AccountingIntakePort> = Object.freeze({ name: 'accounting.intake' });
/**
 * Port key of `masterdata.read` (provided by the host that owns master data).
 * @bizcity-role CTR INT
 */
export const MASTERDATA_READ_PORT: ContractPortKey<'masterdata.read', MasterdataReadPort> = Object.freeze({ name: 'masterdata.read' });

/**
 * Versioned event emitted by Purchase when a purchase document is approved: `type` + `version` for `emitEvent`.
 * @bizcity-role CTR EVT
 */
export const PURCHASE_APPROVED_EVENT = Object.freeze({ type: 'mua-hang.purchase.approved', version: 1, source: 'mua-hang' } as const);
/** docKey of a purchase document: `mh:<id>`. */
export const PURCHASE_DOC_KEY_RE = /^mh:[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
/**
 * Data of `mua-hang.purchase.approved@1`. Codes and numbers only (no personal data, no ledger accounts), as the event envelope requires.
 * @bizcity-role CTR EVT
 */
export const purchaseApprovedV1Schema = z.object({
  docKey: z.string().regex(PURCHASE_DOC_KEY_RE),
  purchaseId: z.string().trim().min(1).max(64),
  /** Version of the purchase document that was approved (≥ 1); a re-approval after edit is a new version. */
  docVersion: z.number().int().min(1),
  approvedAt: z.string().datetime({ offset: true }),
  partnerCode: z.string().trim().min(1).max(64),
  branchCode: z.string().trim().min(1).max(64).optional(),
  currency: z.string().regex(/^[A-Z]{3}$/).default('VND'),
  totals: z.object({ beforeTax: z.number().finite(), tax: z.number().finite(), total: z.number().finite() }),
  lineCount: z.number().int().min(1).max(2000),
}).strict();
/**
 * Parsed data of `mua-hang.purchase.approved@1`.
 * @bizcity-role CTR EVT
 */
export type PurchaseApprovedV1 = z.infer<typeof purchaseApprovedV1Schema>;
/**
 * Dedupe key of the approved event (and idempotency key of the accounting intake request): `<docKey>@<docVersion>`.
 * @bizcity-role CTR EVT
 */
export function purchaseApprovedDedupeKey(docKey: string, docVersion: number): string {
  if (!PURCHASE_DOC_KEY_RE.test(docKey)) throw new Error(`docKey "${docKey}" phải dạng mh:<id>`);
  if (!Number.isInteger(docVersion) || docVersion < 1) throw new Error(`docVersion ${docVersion} phải là số nguyên ≥ 1`);
  return `${docKey}@${docVersion}`;
}
