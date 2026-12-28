// @bizcity-layer P permissions
// [2026-12-28 05:17 PM Johnny Chu - Chu Hoàng Anh] OB-B1 — phạm vi hệ thống tường minh cho RLS: đường phải nhìn mọi đơn vị trước khi biết đơn vị (tra khoá / vé / mã, dispatcher, đồng hồ, số đo).
/**
 * PHẠM VI HỆ THỐNG (OB-B1). RLS của lõi (bizcity_tenant_visible) chỉ cho thấy dòng của đơn vị trong `bizcity.tenant_id`. Một số đường
 * hợp lệ chạy TRƯỚC khi biết đơn vị — tra khoá API / vé làm mới / mã một lần theo băm, dispatcher lấy việc giao đến hạn của mọi đơn vị,
 * đồng hồ phát sự kiện cho mọi đơn vị, số đo outbox. Các đường đó gọi `withSystemScope`: đặt `bizcity.tenant_scope = 'all'` CỤC BỘ trong
 * giao dịch, chạy `fn`, trả lại rỗng ngay sau đó (giao dịch của người gọi đi tiếp với RLS như cũ). Lý do thuộc tập đóng
 * `SystemScopeReason` (đọc mã là thấy mọi chỗ mở), mỗi lần mở được đếm và gắn sự kiện `bizcity.system_scope` vào span đang chạy
 * (chỉ lý do — không đơn vị, không khoá, không băm).
 * @bizcity-role GRD DAT
 */
import { sql, type Kysely, type Transaction } from 'kysely';
import { trace } from '@opentelemetry/api';
import type { Database } from '../../db/types.js';
import type { Db } from '../../db/client.js';

/**
 * Lý do mở phạm vi hệ thống — tập đóng: thêm lý do mới là một thay đổi được duyệt, không phải chuỗi tự do.
 * @bizcity-role CTR GRD
 */
export type SystemScopeReason =
  | 'auth.api-key' | 'auth.refresh' | 'auth.token'
  | 'events.dispatch' | 'events.clock' | 'events.metrics' | 'events.peer'
  | 'sync.inbox'
  // [2026-12-28 11:23 PM Johnny Chu - Chu Hoàng Anh] OB-B1 — số đơn vị còn bật module khi gỡ (uninstallModules, chỉ báo cáo, gộp mọi đơn vị)
  | 'modules.uninstall-count'
  // [2026-12-28 11:43 PM Johnny Chu - Chu Hoàng Anh] OB-B1 — đổi khoá gốc bí mật: mã lại khoá dữ liệu của mọi đơn vị trong một giao dịch (rotateSecretsMasterKey)
  | 'secrets.rotate';

const uses = new Map<SystemScopeReason, number>();

/**
 * Số lần mở phạm vi hệ thống theo lý do trong tiến trình này (tự chẩn đoán, test).
 * @bizcity-role TRS
 */
export function systemScopeUses(): Record<string, number> { return Object.fromEntries(uses); }

/**
 * Chạy `fn` với RLS nhìn mọi đơn vị (`bizcity.tenant_scope = 'all'`, cục bộ giao dịch). `conn` là giao dịch ⇒ dùng chính nó và
 * trả phạm vi về rỗng sau `fn` (kể cả khi `fn` ném); `conn` là `db` gốc ⇒ mở giao dịch riêng. Chỉ dùng cho truy vấn chạy trước khi
 * biết đơn vị hoặc vốn gộp mọi đơn vị; xong việc tra thì gắn đơn vị (enterTenant / withRequestContext) rồi mới làm tiếp.
 * @bizcity-role GRD DAT
 */
export async function withSystemScope<T>(conn: Db, reason: SystemScopeReason, fn: (tx: Transaction<Database>) => Promise<T>): Promise<T> {
  uses.set(reason, (uses.get(reason) ?? 0) + 1);
  trace.getActiveSpan()?.addEvent('bizcity.system_scope', { 'bizcity.system_scope.reason': reason });
  const run = async (tx: Transaction<Database>): Promise<T> => {
    await sql`SELECT set_config('bizcity.tenant_scope', 'all', true)`.execute(tx);
    try {
      return await fn(tx);
    } finally {
      // Giao dịch đã hỏng (fn ném lỗi CSDL) ⇒ câu trả lại cũng hỏng; cài đặt cục bộ chết theo giao dịch nên bỏ qua lỗi này, giữ lỗi gốc.
      await sql`SELECT set_config('bizcity.tenant_scope', '', true)`.execute(tx).catch(() => undefined); // nuot-loi: giao dịch đã huỷ thì cài đặt cục bộ đã mất theo
    }
  };
  return conn.isTransaction ? run(conn as Transaction<Database>) : (conn as Kysely<Database>).transaction().execute(run);
}
