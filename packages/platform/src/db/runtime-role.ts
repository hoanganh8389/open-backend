// @bizcity-layer P data
// [2026-12-12 01:22 AM Johnny Chu - Chu Hoàng Anh] META-2 (bizcity-platform LCL-META) — TSDoc tiếng Anh cho API công khai còn thiếu mô tả + thẻ @bizcity-role; chỉ chú thích, không đổi hành vi (K0)
// [2026-12-06 10:14 PM Johnny Chu - Chu Hoàng Anh] ADR-0013 (cll:0001) — vai chạy của app: tạo vai NOLOGIN NOSUPERUSER NOBYPASSRLS nếu chưa có, cấp DML + dùng sequence + gọi hàm; chỉ ở bước migrate (D2), tên kiểm trước khi kết nối (D3), chạy lại được (D4).
// [2026-12-07 08:57 AM Johnny Chu - Chu Hoàng Anh] ADR-0013 phụ lục A (cll:0001) — cấp quyền MỘT LẦN, đánh dấu bằng quyền mặc định (pg_default_acl); đã có ⇒ không GRANT lại (không trả quyền app đã thu: bảng sổ, cột tiền, hàm SECURITY DEFINER); bảng không có quyền nào ⇒ cảnh báo.
/**
 * VAI CHẠY CỦA APP (ADR-0013). Một app một CSDL chạy API dưới `DB_SET_ROLE` để RLS có hiệu lực; vai đó phải tồn tại và có quyền dữ liệu.
 * Trước ADR-0013 mỗi app tự viết `ensureAppRole` (open-cake, open-kiot — ca CLL cll:0001); nay lõi làm ở bước migrate.
 *
 * - Tên vai kiểm bằng biểu thức TRƯỚC khi mở kết nối; câu lệnh dựng bằng `format('%I')` của Postgres, không ghép chuỗi.
 * - Vai chưa có ⇒ tạo `NOLOGIN NOSUPERUSER NOBYPASSRLS` (hai tiến trình cùng tạo ⇒ một bên gặp trùng, bỏ qua).
 * - Vai đã có mà là superuser / BYPASSRLS ⇒ dừng (RUNTIME_ROLE_PRIVILEGED): cấp quyền cho vai đó vô nghĩa, RLS không giữ được nó.
 * - `GRANT <vai> TO CURRENT_USER` để vai đăng nhập SET ROLE sang được (superuser: thừa, bỏ qua lỗi).
 * - Quyền: USAGE schema public; SELECT/INSERT/UPDATE/DELETE mọi bảng; USAGE/SELECT mọi sequence; EXECUTE mọi hàm. Không quyền DDL, không làm chủ bảng.
 * - Phụ lục A: chỉ cấp khi CURRENT_USER CHƯA đặt quyền mặc định trên bảng cho vai (vai mới, hoặc bản cài cũ) — cấp mọi đối tượng + ALTER DEFAULT PRIVILEGES
 *   trong một giao dịch, dấu (quyền mặc định) đặt cuối. Đã có dấu ⇒ không GRANT gì: bảng migration sau tạo có quyền nhờ quyền mặc định; quyền app đã thu giữ nguyên.
 *   App tự đặt quyền mặc định trong migration (vd open-ketoan 0032) ⇒ lõi không bao giờ cấp. Bảng vai không có quyền nào ⇒ log cảnh báo, không tự cấp.
 */
import { createHash, createHmac, pbkdf2Sync, randomBytes } from 'node:crypto';
import pg from 'pg';
import { guardClient } from './site.js'; // [2026-12-10 07:37 PM Johnny Chu - Chu Hoàng Anh] L-204

/**
 * Pattern a runtime database role name must match: lowercase letter or underscore, then 1-62 lowercase letters, digits or underscores.
 * @bizcity-role GRD
 */
export const RUNTIME_ROLE_RE = /^[a-z_][a-z0-9_]{1,62}$/;

/**
 * Error raised for an invalid (`RUNTIME_ROLE_INVALID`) or over-privileged (`RUNTIME_ROLE_PRIVILEGED`) runtime database role; the code prefixes the message.
 * @bizcity-role GRD
 */
export class RuntimeRoleError extends Error {
  constructor(readonly code: 'RUNTIME_ROLE_INVALID' | 'RUNTIME_ROLE_PRIVILEGED', message: string) { super(`${code}: ${message}`); this.name = 'RuntimeRoleError'; }
}

/**
 * Kiểm tên vai (không chạm CSDL). Sai ⇒ RuntimeRoleError RUNTIME_ROLE_INVALID.
 * @bizcity-role GRD
 */
export function assertRuntimeRoleName(role: string): void {
  if (!RUNTIME_ROLE_RE.test(role)) throw new RuntimeRoleError('RUNTIME_ROLE_INVALID', `runtime role "${role}" must match ${RUNTIME_ROLE_RE}`);
}

// [2026-12-30 08:21 PM Johnny Chu - Chu Hoàng Anh] OB-L2-RTLOGIN (owner 2026-12-30, option 3) — the runtime role may get its own LOGIN (separate migrate and runtime logins): the server then logs in as a
//   non-privileged role and RESET ROLE cannot climb back to the owner. The password never reaches PostgreSQL as text: the SCRAM-SHA-256 verifier is
//   computed here and sent as the password, so a server statement log (log_statement = ddl / all) shows only the verifier. Letters and digits only
//   (it goes into a postgres:// URL, and SASLprep is the identity on ASCII alphanumerics).
/**
 * Pattern a runtime login password must match: 24–128 ASCII letters or digits.
 * @bizcity-role GRD
 */
export const RUNTIME_PASSWORD_RE = /^[A-Za-z0-9]{24,128}$/;

/**
 * Check a runtime login password without touching the database. Wrong ⇒ RuntimeRoleError RUNTIME_ROLE_INVALID; the message never contains the password.
 * @bizcity-role GRD
 */
export function assertRuntimePassword(password: string): void {
  if (!RUNTIME_PASSWORD_RE.test(password)) throw new RuntimeRoleError('RUNTIME_ROLE_INVALID', `runtime login password must match ${RUNTIME_PASSWORD_RE} (${password.length} characters given)`);
}

/**
 * SCRAM-SHA-256 verifier of `password` (RFC 5802 / 7677, PostgreSQL format `SCRAM-SHA-256$<iter>:<salt>$<StoredKey>:<ServerKey>`).
 * @bizcity-role GRD
 */
export function scramVerifier(password: string, salt: Buffer = randomBytes(16), iterations = 4096): string {
  const salted = pbkdf2Sync(Buffer.from(password, 'utf8'), salt, iterations, 32, 'sha256');
  const clientKey = createHmac('sha256', salted).update('Client Key').digest();
  const storedKey = createHash('sha256').update(clientKey).digest();
  const serverKey = createHmac('sha256', salted).update('Server Key').digest();
  return `SCRAM-SHA-256$${iterations}:${salt.toString('base64')}$${storedKey.toString('base64')}:${serverKey.toString('base64')}`;
}

type Q = Pick<pg.Client, 'query'>;
async function ddl(c: Q, template: string, ...names: string[]): Promise<void> {
  const q = await c.query<{ q: string }>('SELECT format($1, VARIADIC $2::text[]) AS q', [template, names]);
  await c.query(q.rows[0]!.q);
}

/**
 * SQL grant templates (with `%I` for the role) giving the app runtime role usage on `public` and DML, sequence and function execute rights on all its objects.
 * @bizcity-role GRD DAT
 */
export const RUNTIME_ROLE_GRANTS = [
  'GRANT USAGE ON SCHEMA public TO %I',
  'GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO %I',
  'GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO %I',
  'GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO %I',
] as const;

/**
 * Quyền mặc định cho đối tượng CURRENT_USER tạo sau này — cùng tập với RUNTIME_ROLE_GRANTS. Mục trên bảng là dấu "đã cấp" (phụ lục A).
 * @bizcity-role GRD DAT
 */
export const RUNTIME_ROLE_DEFAULT_GRANTS = [
  'ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO %I',
  'ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO %I',
  'ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO %I', // cuối: dấu
] as const;

/** CURRENT_USER đã đặt quyền mặc định trên bảng (schema public hoặc toàn CSDL) trao cho vai chưa? */
async function hasDefaultTableAcl(c: Q, role: string): Promise<boolean> {
  const r = await c.query<{ ok: boolean }>(`SELECT EXISTS (
      SELECT 1 FROM pg_default_acl d LEFT JOIN pg_namespace n ON n.oid = d.defaclnamespace, aclexplode(d.defaclacl) a
       WHERE d.defaclrole = (SELECT oid FROM pg_roles WHERE rolname = current_user) AND d.defaclobjtype = 'r'
         AND (d.defaclnamespace = 0 OR n.nspname = 'public') AND a.grantee = (SELECT oid FROM pg_roles WHERE rolname = $1)) AS ok`, [role]);
  return r.rows[0]!.ok;
}

/** Bảng trong public mà vai không có quyền nào (cả bảng lẫn cột) — để cảnh báo (A-D3). */
async function uncoveredTables(c: Q, role: string): Promise<string[]> {
  const r = await c.query<{ t: string }>(`SELECT c.relname AS t FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')
       AND NOT has_table_privilege($1, c.oid, 'SELECT, INSERT, UPDATE, DELETE') AND NOT has_any_column_privilege($1, c.oid, 'SELECT, INSERT, UPDATE')
     ORDER BY 1`, [role]);
  return r.rows.map((x) => x.t);
}

/**
 * Tạo (nếu chưa có) và cấp quyền cho vai chạy của app. Gọi SAU khi áp migration, bằng kết nối chủ bảng. Trả `created` = vai mới tạo lần này, `granted` = lần này có cấp quyền (phụ lục A).
 * @bizcity-role GRD DAT RNT
 */
export async function ensureRuntimeRole(connectionString: string, role: string, log: (msg: string) => void = () => {}): Promise<{ role: string; created: boolean; granted: boolean }> {
  assertRuntimeRoleName(role);
  const c = guardClient(new pg.Client({ connectionString }));
  await c.connect();
  try {
    const cur = await c.query<{ rolsuper: boolean; rolbypassrls: boolean }>('SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = $1', [role]);
    let created = false;
    if (!cur.rowCount) {
      try { await ddl(c, 'CREATE ROLE %I NOLOGIN NOSUPERUSER NOBYPASSRLS', role); created = true; }
      catch (e) { if ((e as { code?: string }).code !== '42710' && (e as { code?: string }).code !== '23505') throw e; } // nuot-loi: tiến trình khác vừa tạo — đã có là đủ
    } else {
      const r = cur.rows[0]!;
      const bad = [r.rolsuper && 'superuser', r.rolbypassrls && 'bypassrls'].filter(Boolean);
      if (bad.length) throw new RuntimeRoleError('RUNTIME_ROLE_PRIVILEGED', `role "${role}" is ${bad.join(', ')} — RLS cannot hold it; use a plain role`);
    }
    await ddl(c, 'GRANT %I TO CURRENT_USER', role).catch(() => undefined); // nuot-loi: superuser không cần (và có thể báo vòng thành viên) — SET ROLE vẫn được
    const granted = !(await hasDefaultTableAcl(c, role));
    if (granted) {
      await c.query('BEGIN');
      try {
        for (const g of RUNTIME_ROLE_GRANTS) await ddl(c, g, role);
        for (const g of RUNTIME_ROLE_DEFAULT_GRANTS) await ddl(c, g, role);
        await c.query('COMMIT');
      } catch (e) { await c.query('ROLLBACK').catch(() => undefined); throw e; } // nuot-loi: rollback hỏng thì lỗi gốc vẫn ném
      log(`Vai chạy ${role}: ${created ? 'đã tạo, ' : ''}đã cấp quyền dữ liệu + quyền mặc định (một lần)`);
    } else {
      log(`Vai chạy ${role}: đã có quyền mặc định — không cấp lại (giữ quyền app đã thu)`);
    }
    const bare = await uncoveredTables(c, role);
    if (bare.length) log(`CẢNH BÁO vai chạy ${role} không có quyền nào trên ${bare.length} bảng: ${bare.slice(0, 20).join(', ')}${bare.length > 20 ? ', …' : ''} — migration chạy bằng tài khoản khác, hoặc app cố ý thu hết (ADR-0013 A-D3)`);
    return { role, created, granted };
  } finally { await c.end(); }
}

// [2026-12-31 03:17 PM Johnny Chu - Chu Hoàng Anh] OB-L3 H1 (L-331) — the system role of the database (0041) and the system login next to the runtime login.
/** SQL giving the name of this database's system role (migration 0041); NULL before 0041. */
const SYSTEM_ROLE_SQL = "SELECT CASE WHEN to_regproc('public.bizcity_system_role') IS NULL THEN NULL ELSE public.bizcity_system_role() END AS r";

/**
 * Name of the system login that goes with runtime role `role`: `<role>_sys`. It is a member of the database's system role and of the runtime role (table rights), nothing else.
 * Too long for PostgreSQL (63 bytes) ⇒ RuntimeRoleError RUNTIME_ROLE_INVALID.
 * @bizcity-role GRD
 */
export function systemLoginName(role: string): string {
  assertRuntimeRoleName(role);
  const name = `${role}_sys`;
  if (name.length > 63) throw new RuntimeRoleError('RUNTIME_ROLE_INVALID', `runtime role "${role}" is too long for its system login "${name}" (63 characters at most): pick a runtime role of 59 characters or fewer`);
  return name;
}

/**
 * Password of the system login, derived from the runtime login password (HMAC-SHA-256, 64 hex characters). The server derives the same value from its own
 * DATABASE_URL, so no second secret is stored; SQL running on the runtime connection never sees either password.
 * @bizcity-role GRD
 */
export function systemLoginPassword(runtimePassword: string): string {
  return createHmac('sha256', runtimePassword).update('bizcity-system-scope@1').digest('hex');
}

/**
 * The database's system role (0041): create it again if it is missing (a restore onto another server), and make the connecting owner a member. The role
 * itself has no table rights: its members do (the owner, the system login, which is also in the runtime role). Returns the role name, or null before
 * core migration 0041. Call with the owner connection after migrations.
 * `renew`: give this database a NEW system role name first — a database cloned from a template (site provisioner) must not share the template's role.
 * @bizcity-role GRD DAT RNT
 */
export async function ensureSystemRole(connectionString: string, opts: { renew?: boolean } = {}): Promise<string | null> {
  const c = guardClient(new pg.Client({ connectionString }));
  await c.connect();
  try {
    // [2026-12-31 03:41 PM Johnny Chu - Chu Hoàng Anh] OB-L3 H1 (L-331) — a clone gets its own role name (same body shape as migration 0041)
    if (opts.renew && (await c.query<{ r: string | null }>(SYSTEM_ROLE_SQL)).rows[0]!.r) {
      // [2026-12-31 04:01 PM Johnny Chu - Chu Hoàng Anh] OB-L3 H1 (L-331) — name from the (new) database name only, no clock: reproducible
      await c.query("DO $$ BEGIN EXECUTE format('CREATE OR REPLACE FUNCTION public.bizcity_system_role() RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE AS %L', format('SELECT %L::text', 'bizcity_sys_' || left(md5('bizcity-system@1:' || current_database()), 12))); END $$");
    }
    const sys = (await c.query<{ r: string | null }>(SYSTEM_ROLE_SQL)).rows[0]!.r;
    if (!sys) return null;
    const st = (await c.query<{ has: boolean; sup: boolean; v: number }>("SELECT to_regrole($1) IS NOT NULL AS has, (SELECT rolsuper FROM pg_roles WHERE rolname = current_user) AS sup, current_setting('server_version_num')::int AS v", [sys])).rows[0]!;
    if (!st.has) {
      try { await ddl(c, 'CREATE ROLE %I NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE', sys); }
      catch (e) { if ((e as { code?: string }).code !== '42710' && (e as { code?: string }).code !== '23505') throw e; } // nuot-loi: tiến trình khác vừa tạo — đã có là đủ
    }
    if (!st.sup) {
      try { await ddl(c, st.v >= 160000 ? 'GRANT %I TO CURRENT_USER WITH INHERIT FALSE, SET TRUE' : 'GRANT %I TO CURRENT_USER', sys); }
      catch (e) { // the role was made by another login (a superuser): already a member that may SET ROLE is enough; otherwise say what to run
        if ((e as { code?: string }).code !== '42501') throw e;
        if (!(await c.query<{ ok: boolean }>("SELECT pg_has_role(current_user, $1, 'MEMBER') AS ok", [sys])).rows[0]!.ok) {
          throw new RuntimeRoleError('RUNTIME_ROLE_INVALID', `the migrate login cannot grant itself the system role "${sys}": as a superuser run GRANT ${sys} TO <migrate login> WITH ADMIN OPTION, then migrate again`);
        }
      }
    }
    return sys;
  } finally { await c.end(); }
}

/**
 * Create or rotate the system login `<role>_sys` (LOGIN, member of the database's system role and of `role`) with the password derived from `runtimePassword`.
 * Call with the owner connection after ensureSystemRole. Only the SCRAM verifier reaches PostgreSQL. Null before core migration 0041.
 * @bizcity-role GRD DAT RNT
 */
export async function ensureSystemLogin(connectionString: string, role: string, runtimePassword: string, log: (msg: string) => void = () => {}): Promise<{ login: string } | null> {
  if (!runtimePassword) throw new RuntimeRoleError('RUNTIME_ROLE_INVALID', 'system login: the runtime login password is empty');
  const login = systemLoginName(role);
  const c = guardClient(new pg.Client({ connectionString }));
  await c.connect();
  try {
    const sys = (await c.query<{ r: string | null }>(SYSTEM_ROLE_SQL)).rows[0]!.r;
    if (!sys) return null;
    const cur = await c.query<{ rolsuper: boolean; rolbypassrls: boolean; rolcreaterole: boolean }>('SELECT rolsuper, rolbypassrls, rolcreaterole FROM pg_roles WHERE rolname = $1', [login]);
    if (cur.rows[0] && (cur.rows[0].rolsuper || cur.rows[0].rolbypassrls || cur.rows[0].rolcreaterole)) throw new RuntimeRoleError('RUNTIME_ROLE_PRIVILEGED', `role "${login}" is privileged — a system login must be a plain role`);
    const verifier = scramVerifier(systemLoginPassword(runtimePassword));
    if (!cur.rowCount) {
      try { await ddl(c, 'CREATE ROLE %I LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE PASSWORD %L', login, verifier); }
      catch (e) { if ((e as { code?: string }).code !== '42710' && (e as { code?: string }).code !== '23505') throw e; await ddl(c, 'ALTER ROLE %I LOGIN PASSWORD %L', login, verifier); } // nuot-loi: tiến trình khác vừa tạo — đổi mật khẩu là đủ
    } else await ddl(c, 'ALTER ROLE %I LOGIN PASSWORD %L', login, verifier);
    for (const r of [sys, role]) if (!(await c.query<{ ok: boolean }>("SELECT pg_has_role($1, $2, 'MEMBER') AS ok", [login, r])).rows[0]!.ok) await ddl(c, 'GRANT %I TO %I', r, login);
    await ddl(c, 'GRANT CONNECT ON DATABASE %I TO %I', (await c.query<{ d: string }>('SELECT current_database() AS d')).rows[0]!.d, login); // [2026-12-31 03:41 PM Johnny Chu - Chu Hoàng Anh] OB-L3 H1 — a site database revokes CONNECT from PUBLIC
    log(`Đăng nhập hệ thống ${login}: thành viên ${sys} + ${role} — chỉ withSystemScope dùng`);
    return { login };
  } finally { await c.end(); }
}

// [2026-12-30 10:35 PM Johnny Chu - Chu Hoàng Anh] OB-L2-RTLOGIN — be-mat: ensureRuntimeRole keeps its exact signature; the login is a separate, additive export
/**
 * Give the runtime role its own LOGIN with `password` (separate migrate and runtime logins, owner 2026-12-30 option 3). Call after ensureRuntimeRole, with the
 * owner connection. The password reaches PostgreSQL only as a SCRAM-SHA-256 verifier computed here (no SQL text, parameter or statement log carries it);
 * calling it again with another password rotates it. Name and password are checked before connecting; the message never contains the password.
 * @bizcity-role GRD DAT RNT
 */
export async function ensureRuntimeLogin(connectionString: string, role: string, password: string, log: (msg: string) => void = () => {}): Promise<{ role: string; login: true }> {
  assertRuntimeRoleName(role);
  assertRuntimePassword(password);
  const c = guardClient(new pg.Client({ connectionString }));
  await c.connect();
  try {
    const cur = await c.query<{ rolsuper: boolean; rolbypassrls: boolean; rolcreaterole: boolean }>('SELECT rolsuper, rolbypassrls, rolcreaterole FROM pg_roles WHERE rolname = $1', [role]);
    if (!cur.rowCount) throw new RuntimeRoleError('RUNTIME_ROLE_INVALID', `role "${role}" does not exist: run ensureRuntimeRole (migrate with APP_RUNTIME_ROLE) first`);
    const r = cur.rows[0]!;
    const bad = [r.rolsuper && 'superuser', r.rolbypassrls && 'bypassrls', r.rolcreaterole && 'createrole'].filter(Boolean);
    if (bad.length) throw new RuntimeRoleError('RUNTIME_ROLE_PRIVILEGED', `role "${role}" is ${bad.join(', ')} — a runtime login must be a plain role`);
    await ddl(c, 'ALTER ROLE %I LOGIN PASSWORD %L', role, scramVerifier(password));
    log(`Vai chạy ${role}: đăng nhập riêng (LOGIN, mật khẩu SCRAM) — máy chủ đăng nhập bằng vai này`);
    return { role, login: true };
  } finally { await c.end(); }
}
