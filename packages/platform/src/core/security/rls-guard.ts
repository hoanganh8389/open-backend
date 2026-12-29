// @bizcity-layer P permissions
// [2026-12-28 10:17 PM Johnny Chu - Chu Hoàng Anh] OB-B1 — kiểm HÀNH VI của RLS lõi: thiếu đơn vị + không phạm vi hệ thống ⇒ bizcity_tenant_visible phải trả false (bắt migration app định nghĩa lại hàm theo kiểu mở).
/**
 * CANH RLS ĐÓNG (OB-B1). Từ 0039, `public.bizcity_tenant_visible(bigint)` trả false cho dòng của đơn vị khi chưa gắn đơn vị. App nào có
 * migration riêng CREATE OR REPLACE hàm này (ví dụ thân "COALESCE(…, true)" kiểu cũ) và chạy SAU 0038 / 0039 thì RLS mở lại âm thầm.
 * Kiểm bằng hành vi, không đọc mã nguồn hàm: trong MỘT giao dịch, đặt cục bộ `bizcity.tenant_id = ''` và `bizcity.tenant_scope = ''`
 * (không bao giờ chạy trong đơn vị, không mở phạm vi hệ thống), gọi hàm cho đơn vị 1, rồi ROLLBACK. Máy chủ (readiness) và
 * `bizcity doctor` dùng chung câu và kết luận này.
 * @bizcity-role GRD DAT TRS
 */

/** Mã lỗi: hàm trả true khi thiếu đơn vị. @bizcity-role CTR GRD */
export const RLS_FAIL_OPEN = 'UAR_RLS_FAIL_OPEN';
/** Mã lỗi: không có hàm (chưa chạy migration lõi). @bizcity-role CTR GRD */
export const RLS_MISSING = 'UAR_RLS_MISSING';

/** Các câu chạy theo thứ tự trên MỘT kết nối. Câu 3: phạm vi như phiên đang có (phiên mới chưa từng đặt ⇒ NULL — ca dễ bị che); câu 5: phạm vi rỗng. @bizcity-role GRD DAT */
// [2026-12-28 10:26 PM Johnny Chu - Chu Hoàng Anh] OB-B1 — đo cả phạm vi CHƯA ĐẶT (NULL, phiên mới) lẫn phạm vi rỗng: chỉ đo rỗng thì thân thiếu COALESCE (ra NULL) lọt qua
export const RLS_GUARD_SQL: readonly string[] = [
  'BEGIN',
  "SELECT set_config('bizcity.tenant_id', '', true)",
  "SELECT current_setting('bizcity.tenant_scope', true) AS scope, public.bizcity_tenant_visible(1::bigint) AS open",
  "SELECT set_config('bizcity.tenant_scope', '', true)",
  'SELECT public.bizcity_tenant_visible(1::bigint) AS open',
];

/** Kết luận của lần kiểm. @bizcity-role CTR GRD */
export interface RlsGuardResult { ok: boolean; code?: typeof RLS_FAIL_OPEN | typeof RLS_MISSING; detail: string; hint?: string }

/**
 * Chạy lần kiểm trên một kết nối thô (pg.Client hay tương đương: `query(text)` trả `{ rows }`). Luôn ROLLBACK, kể cả khi lỗi.
 * @bizcity-role GRD DAT TRS
 */
export async function checkRlsFailClosed(client: { query(text: string): Promise<{ rows: Array<Record<string, unknown>> }> }): Promise<RlsGuardResult> {
  const seen: unknown[] = [];
  try {
    for (const q of RLS_GUARD_SQL) {
      const row = (await client.query(q)).rows[0];
      if (row && 'open' in row && (!('scope' in row) || row.scope !== 'all')) seen.push(row.open); // phiên đang mở phạm vi hệ thống ⇒ câu 3 không đo được
    }
  } catch (e) {
    if ((e as { code?: string }).code === '42883') {
      return { ok: false, code: RLS_MISSING, detail: `${RLS_MISSING} public.bizcity_tenant_visible(bigint) does not exist`, hint: 'run the core migrations (bizcity migrate apply)' };
    }
    throw e;
  } finally {
    await client.query('ROLLBACK').catch(() => undefined); // nuot-loi: giao dịch kiểm chỉ đọc; lỗi gốc (nếu có) đã ném ở trên
  }
  // Đạt chỉ khi MỌI lần đo ra đúng false: true (mở) và NULL (hợp đồng boolean vỡ) đều là lỗi.
  const open = seen.find((v) => v !== false);
  return seen.length > 0 && open === undefined
    ? { ok: true, detail: 'row-level security denies tenant rows when the tenant is missing' }
    : { ok: false, code: RLS_FAIL_OPEN,
        detail: `${RLS_FAIL_OPEN} public.bizcity_tenant_visible(bigint) returns ${open === null ? 'NULL' : String(open)} (not false) with no tenant and no system scope — an app migration redefined it fail-open, tenants are not isolated outside a request`,
        hint: 'remove the app migration that redefines public.bizcity_tenant_visible, or give it the body of core migration 0039 (same signature: deny when bizcity.tenant_id is empty, allow tenant_id IS NULL and bizcity.tenant_scope = \'all\'), and make it run before core 0039' };
}
