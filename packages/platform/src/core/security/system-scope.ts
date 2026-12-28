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
import { Errors } from '../errors.js';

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

// [2026-12-29 01:43 AM Johnny Chu - Chu Hoàng Anh] OB-B1 — lý do phạm vi hệ thống do app đăng ký: tập đóng của lõi nay kiểm cả lúc chạy (người gọi JS truyền được chuỗi bất kỳ)
const CORE_REASON_LIST = [
  'auth.api-key', 'auth.refresh', 'auth.token', 'events.dispatch', 'events.clock', 'events.metrics', 'events.peer',
  'sync.inbox', 'modules.uninstall-count', 'secrets.rotate',
] as const satisfies readonly SystemScopeReason[];
// thêm lý do vào SystemScopeReason mà quên danh sách này ⇒ lỗi biên dịch ở đây
const CORE_REASONS_COMPLETE: Exclude<SystemScopeReason, (typeof CORE_REASON_LIST)[number]> extends never ? true : never = true;
void CORE_REASONS_COMPLETE;
const CORE_REASONS: ReadonlySet<string> = new Set<string>(CORE_REASON_LIST);

/**
 * Lý do của APP: `app:<module>.<việc>`. App không mượn lý do của lõi — mỗi đường cần nhìn mọi đơn vị đăng ký một lý do riêng
 * bằng `registerSystemScopeReason` (lúc nạp module), để số đếm và sự kiện span nói đúng ai mở.
 * @bizcity-role CTR GRD
 */
export type AppSystemScopeReason = `app:${string}`;

/**
 * Khuôn lý do app: tiền tố `app:`, mã module (chữ thường, số, `-` `_`), dấu chấm, tên việc (chữ thường, số, `-` `_` `.`).
 * @bizcity-role CTR GRD
 */
export const APP_SYSTEM_SCOPE_REASON_RE = /^app:[a-z0-9][a-z0-9_-]{0,47}\.[a-z0-9][a-z0-9_.-]{0,63}$/;

const appReasons = new Set<string>();

/**
 * Đăng ký một lý do phạm vi hệ thống của app (`app:<module>.<việc>`). Sai khuôn ⇒ ném lỗi ngay lúc đăng ký. Đăng ký lại cùng lý do
 * không sao. `withSystemScope` từ chối mọi lý do `app:` chưa đăng ký.
 * @bizcity-role GRD DAT
 */
export function registerSystemScopeReason<R extends AppSystemScopeReason>(reason: R): R {
  // [2026-12-29 01:43 AM Johnny Chu - Chu Hoàng Anh] OB-B1 — lý do phạm vi hệ thống do app đăng ký: kiểm khuôn khi đăng ký, không phải lúc mở
  if (typeof reason !== 'string' || !APP_SYSTEM_SCOPE_REASON_RE.test(reason)) {
    throw Errors.validation(`Lý do phạm vi hệ thống "${String(reason)}" sai khuôn: cần app:<module>.<việc> (chữ thường, số, - _ .)`, { reason: 'SYSTEM_SCOPE_REASON_INVALID' });
  }
  appReasons.add(reason);
  return reason;
}

const uses = new Map<SystemScopeReason, number>();
const appUses = new Map<string, number>();

/**
 * Số lần mở phạm vi hệ thống theo lý do trong tiến trình này (tự chẩn đoán, test).
 * @bizcity-role TRS
 */
export function systemScopeUses(): Record<string, number> { return Object.fromEntries(uses); }

/**
 * Số lần mở phạm vi hệ thống theo lý do của APP (`app:…`), đếm riêng với lý do của lõi.
 * @bizcity-role TRS
 */
export function appSystemScopeUses(): Record<string, number> { return Object.fromEntries(appUses); }

/**
 * Chạy `fn` với RLS nhìn mọi đơn vị (`bizcity.tenant_scope = 'all'`, cục bộ giao dịch). `conn` là giao dịch ⇒ dùng chính nó và
 * trả phạm vi về rỗng sau `fn` (kể cả khi `fn` ném); `conn` là `db` gốc ⇒ mở giao dịch riêng. Chỉ dùng cho truy vấn chạy trước khi
 * biết đơn vị hoặc vốn gộp mọi đơn vị; xong việc tra thì gắn đơn vị (enterTenant / withRequestContext) rồi mới làm tiếp.
 * @bizcity-role GRD DAT
 */
export async function withSystemScope<T>(conn: Db, reason: SystemScopeReason | AppSystemScopeReason, fn: (tx: Transaction<Database>) => Promise<T>): Promise<T> {
  // [2026-12-29 01:43 AM Johnny Chu - Chu Hoàng Anh] OB-B1 — lý do phạm vi hệ thống do app đăng ký: lý do lạ (không thuộc lõi, app chưa đăng ký) ⇒ từ chối TRƯỚC khi mở, không đếm
  if (CORE_REASONS.has(reason)) uses.set(reason as SystemScopeReason, (uses.get(reason as SystemScopeReason) ?? 0) + 1);
  else if (appReasons.has(reason)) appUses.set(reason, (appUses.get(reason) ?? 0) + 1);
  else throw Errors.validation(`Lý do phạm vi hệ thống "${String(reason)}" chưa đăng ký: lõi chỉ nhận lý do của mình; app gọi registerSystemScopeReason('app:<module>.<việc>') trước`, { reason: 'SYSTEM_SCOPE_REASON_UNREGISTERED' });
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
