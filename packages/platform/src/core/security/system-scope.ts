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
import { currentSiteId } from '../../db/site.js';
import { systemDbOf } from '../../db/system-pool.js'; // [2026-12-31 03:23 PM Johnny Chu - Chu Hoàng Anh] OB-L3 H1 (L-331)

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
  // [2026-12-31 03:23 PM Johnny Chu - Chu Hoàng Anh] OB-L3 H1 (L-331) — from 0042 only members of the database's system role open the scope. One statement sets the
  //   scope AND says who may use it: 'member' (owner, superuser, system login) or 'legacy' (core before 0042) ⇒ as before; 'switch' (session login is a member:
  //   DB_SET_ROLE from the owner) ⇒ SET LOCAL ROLE back to the session login for fn, back to the caller's role after; 'none' (runtime login) ⇒ fn runs on the
  //   [2026-12-31 03:46 PM Johnny Chu - Chu Hoàng Anh] OB-L3 H1 — the session login, not the system role: it already has the table rights, so an install that migrates
  //   without APP_RUNTIME_ROLE keeps working; no new boundary is lost (under DB_SET_ROLE, RESET ROLE already reaches that login).
  //   system login's own connection (db/system-pool.ts). No way at all ⇒ SYSTEM_SCOPE_NOT_MEMBER, never a silent "0 rows".
  let outside: { st: string; ro: boolean } | null = null;
  const run = async (tx: Transaction<Database>): Promise<T | typeof VIA_POOL> => {
    // [2026-12-31 04:15 PM Johnny Chu - Chu Hoàng Anh] OB-L3 H1 (L-331) — the 'switch' SET LOCAL ROLE rides in the same statement (one round trip, as before 0042;
    //   peer-delivery T22 measured the extra one). OFFSET 0 keeps the mode computed BEFORE the role changes; 'none' leaves the scope off.
    const p = (await sql<{ prev: string; sys: string | null; mode: ScopeMode; st: string; ro: string }>`SELECT m.prev, m.sys, m.mode, m.st, m.ro,
        set_config('role', CASE WHEN m.mode = 'switch' THEN session_user::text ELSE current_setting('role') END, true) AS role_now,
        set_config('bizcity.tenant_scope', CASE WHEN m.mode IN ('none', 'missing') THEN '' ELSE 'all' END, true) AS scope_on
      FROM (SELECT current_user::text AS prev, s.sys,
          CASE WHEN s.sys IS NULL THEN 'legacy' WHEN to_regrole(s.sys) IS NULL THEN 'missing'
               WHEN pg_has_role(current_user, s.sys, 'MEMBER') THEN 'member'
               WHEN pg_has_role(session_user, s.sys, 'MEMBER') THEN 'switch' ELSE 'none' END AS mode,
          current_setting('statement_timeout') AS st, current_setting('transaction_read_only') AS ro
        FROM (SELECT CASE WHEN to_regproc('public.bizcity_system_role') IS NULL THEN NULL ELSE public.bizcity_system_role() END AS sys) s OFFSET 0) m`.execute(tx)).rows[0]!;
    // [2026-12-31 04:45 PM Johnny Chu - Chu Hoàng Anh] OB-L3 H1 (L-331) — 0042 applied but its role is gone (a restore onto another server, a role dropped by hand):
    //   RLS then honours 'all' for nobody, so say so instead of returning 0 rows.
    if (p.mode === 'missing') throw notMember(`vai hệ thống ${p.sys} không còn trên máy chủ — chạy migrate để tạo lại`);
    if (p.mode === 'none') {
      outside = { st: p.st, ro: p.ro === 'on' };
      return VIA_POOL;
    }
    try {
      return await fn(tx);
    } finally {
      // Giao dịch đã hỏng (fn ném lỗi CSDL) ⇒ câu trả lại cũng hỏng; cài đặt cục bộ chết theo giao dịch nên bỏ qua lỗi này, giữ lỗi gốc.
      const back = p.mode === 'switch' ? sql`SELECT set_config('role', ${p.prev}, true), set_config('bizcity.tenant_scope', '', true)` : sql`SELECT set_config('bizcity.tenant_scope', '', true)`;
      await back.execute(tx).catch(() => undefined); // nuot-loi: giao dịch đã huỷ thì cài đặt cục bộ đã mất theo
    }
  };
  const r = await (conn.isTransaction ? run(conn as Transaction<Database>) : (conn as Kysely<Database>).transaction().execute(run));
  if (r !== VIA_POOL) return r as T;
  const sdb = systemDbOf(currentSiteId());
  if (!sdb) throw notMember('không dựng được địa chỉ đăng nhập hệ thống');
  const o = outside as { st: string; ro: boolean } | null;
  // [2026-12-31 03:37 PM Johnny Chu - Chu Hoàng Anh] OB-L3 H1 (L-331) — the system login missing (auth fails) or not a member (wrong DB_SYSTEM_URL) ⇒ NOT_READY with the remedy, never a silent 0 rows
  return sdb.transaction().execute(async (stx) => {
    // the caller's transaction limits travel with the work: read-only and statement_timeout (readWithTimeout, metrics)
    const ok = (await sql<{ ok: boolean }>`SELECT pg_has_role(current_user, public.bizcity_system_role(), 'MEMBER') AS ok, set_config('statement_timeout', ${o?.st ?? '0'}, true), set_config('bizcity.tenant_scope', 'all', true)`.execute(stx)).rows[0]!.ok;
    if (!ok) throw notMember('đăng nhập hệ thống không phải thành viên vai hệ thống');
    if (o?.ro) await sql`SET TRANSACTION READ ONLY`.execute(stx);
    return fn(stx);
  }).catch((e: unknown) => {
    const code = (e as { code?: string }).code;
    if (code === '28P01' || code === '28000') throw notMember('đăng nhập hệ thống bị từ chối (chưa tạo hoặc sai mật khẩu)', e);
    throw e;
  });
}

const notMember = (why: string, cause?: unknown) => Errors.notReady(`Phạm vi hệ thống cần đăng nhập hệ thống: vai đang chạy không phải thành viên vai hệ thống của database (0042) — ${why}`, {
  reason: 'SYSTEM_SCOPE_NOT_MEMBER',
  remedy: 'run `bizcity migrate apply` with APP_RUNTIME_ROLE and APP_RUNTIME_PASSWORD (it creates <runtime role>_sys), or set DB_SYSTEM_URL to a login that is a member of the system role',
  ...(cause ? { cause: (cause as Error).message } : {}),
});

type ScopeMode = 'legacy' | 'member' | 'switch' | 'none' | 'missing';
const VIA_POOL: unique symbol = Symbol('bizcity.systemScope.viaPool');
