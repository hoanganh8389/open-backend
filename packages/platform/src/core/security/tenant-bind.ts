// @bizcity-layer P permissions
// [2026-12-28 08:49 PM Johnny Chu - Chu Hoàng Anh] OB-B1 — gắn đơn vị ĐÃ BIẾT cho câu đọc chạy ngoài yêu cầu (bước 2, fail-closed): không bao giờ mở phạm vi hệ thống.
/**
 * GẮN ĐƠN VỊ ĐÃ BIẾT (OB-B1 bước 2). Từ 0039 RLS của lõi đóng khi `bizcity.tenant_id` rỗng. Một số hàm nhận đơn vị TƯỜNG MINH
 * (`auth.tenantId`, `input.tenantId`) và có thể chạy ngoài yêu cầu (test, CLI, khởi động). `withKnownTenant` gắn đúng đơn vị đó
 * theo khuôn SI-01 của `runAction`: đã có đơn vị trong ngữ cảnh ⇒ không đổi gì (RLS giữ đơn vị của yêu cầu); giao dịch chưa có đơn vị
 * ⇒ đặt `bizcity.tenant_id` CỤC BỘ giao dịch, chạy `fn`, trả lại rỗng; `db` gốc ⇒ chạy `fn` trong ngữ cảnh mang đơn vị (pool đặt khi mượn kết nối).
 * Khác `withSystemScope`: chỉ thấy MỘT đơn vị, không bao giờ thấy mọi đơn vị.
 * @bizcity-role GRD DAT
 */
import { sql } from 'kysely';
import type { Db } from '../../db/client.js';
import { currentRequest, withRequestContext } from '../request-context.js';

/**
 * Chạy `fn` với RLS gắn vào `tenantId` khi ngữ cảnh chưa có đơn vị. Ngữ cảnh / giao dịch đã có đơn vị thì giữ nguyên (không đổi đơn vị).
 * @bizcity-role GRD DAT
 */
export async function withKnownTenant<T>(conn: Db, tenantId: string, fn: () => Promise<T>): Promise<T> {
  const rc = currentRequest();
  if (rc?.tenantId) return fn();
  if (!conn.isTransaction) {
    return withRequestContext({ ...(rc ?? { requestId: 'tenant-bind', correlationId: 'tenant-bind' }), tenantId: String(tenantId) }, fn);
  }
  const cur = (await sql<{ v: string | null }>`SELECT current_setting('bizcity.tenant_id', true) AS v`.execute(conn)).rows[0]?.v ?? '';
  if (cur) return fn();
  await sql`SELECT set_config('bizcity.tenant_id', ${String(tenantId)}, true)`.execute(conn);
  try {
    return await fn();
  } finally {
    await sql`SELECT set_config('bizcity.tenant_id', '', true)`.execute(conn).catch(() => undefined); // nuot-loi: giao dịch đã huỷ thì cài đặt cục bộ đã mất theo
  }
}
