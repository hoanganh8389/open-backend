// @bizcity-layer P permissions
// [2026-12-27 01:35 PM Johnny Chu - Chu Hoàng Anh] L-257 — tài khoản chủ đầu tiên của một đơn vị, tạo lúc triển khai (vai migration, `bizcity owner create`).
//   Trước: bản cài mới không có đường nào ra người quản trị đầu tiên — core.users.create đòi step-up (khoá dev / API không có mật khẩu),
//   tự đăng ký tắt và không cấp được vai chủ ⇒ app tự viết seed riêng (open-ketoan: mật khẩu mặc định cố định) hoặc ghi tay vào bảng users (open-kiot).
// [2026-12-27 03:55 PM Johnny Chu - Chu Hoàng Anh] L-257 — dev dựng nhanh: mọi trường tuỳ chọn (đơn vị duy nhất, email owner@<mã>.local, tên "Owner"),
//   mật khẩu tự chọn qua chính sách lõi (không bắt đổi), `ifMissing` để script setup của app gọi lại mỗi lần chạy mà không lỗi.
/**
 * First owner of a tenant, created at deploy time with the migration role (`bizcity owner create`).
 *
 * The rule is the pure function `decideFirstOwner`: the tenant must exist, must have no active administrator yet
 * (after that, people are added with `core.users.create` from the app), and the email must be free.
 * With no `password`, the password is a core temporary password (`generateTemporaryPassword`), returned once and never stored
 * in clear; the owner must change it at the first sign-in (`must_change_password`). A password chosen by the operator passes
 * the core password policy (`checkPassword`) and is not forced to change.
 *
 * Dev defaults, so one command with no flags works on a fresh install: the only tenant, `owner@<tenant code>.local`,
 * full name "Owner", a temporary password. `ifMissing` turns "already has an owner" into a skipped result for setup scripts.
 */
import type { Db } from '../db/client.js';
import { checkPassword, normEmail } from './security/auth-policy.js';
import { hashPassword } from './security/password.js';
import { enterTenant, weakPassword } from './auth-session.js';
import { emailTaken, minLengthOf } from './auth-token-actions.js';
import { AppError, Errors } from './errors.js';
import { ADMIN_ROLES, OWNER_ROLE, roleDef } from './roles.js';
// [2026-12-29 11:36 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OPS-TENANT — thêm đơn vị / người dùng quyền hạn chế lúc triển khai (OB-L0 2026-12-29: Q1–Q3 đã duyệt)
import { rolePermissions } from './auth.js';
import { writeAudit } from './audit.js';
import { activeAdminIds, generateTemporaryPassword } from './users-admin-actions.js';

/**
 * Why a first owner cannot be created: no tenant with that code, the tenant already has an active administrator, or the email is in use.
 * @bizcity-role GRD
 */
export type FirstOwnerRefusal = 'TENANT_NOT_FOUND' | 'FIRST_OWNER_EXISTS' | 'USER_EMAIL_TAKEN';

/**
 * Pure rule of `createFirstOwner`: checks in this order — tenant, existing administrators, email. `null` ⇒ create.
 * @bizcity-role GRD
 */
export function decideFirstOwner(s: { tenantFound: boolean; activeAdmins: number; emailTaken: boolean }): FirstOwnerRefusal | null {
  if (!s.tenantFound) return 'TENANT_NOT_FOUND';
  if (s.activeAdmins > 0) return 'FIRST_OWNER_EXISTS';
  if (s.emailTaken) return 'USER_EMAIL_TAKEN';
  return null;
}

// [2026-12-28 06:10 PM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-02 — cài mới chưa có đơn vị nào: createTenant tạo ĐƠN VỊ ĐẦU TIÊN, chỉ khi CSDL không có đơn vị nào (không bao giờ thêm đơn vị thứ hai)
/**
 * Should `createFirstOwner` create the tenant? Only when the tenant is missing, the caller asked (`createTenant`) and the database has no tenant at all.
 * @bizcity-role GRD
 */
export function decideFirstTenant(s: { tenantFound: boolean; tenantsTotal: number; createTenant: boolean }): 'use' | 'create' | 'TENANT_NOT_FOUND' {
  if (s.tenantFound) return 'use';
  return s.createTenant && s.tenantsTotal === 0 ? 'create' : 'TENANT_NOT_FOUND';
}

/**
 * Input of `createFirstOwner`. Only `by` (kept in `users.invited_by`) is required: no `tenantCode` ⇒ the only tenant;
 * no `email` ⇒ `owner@<tenant code>.local`; no `fullName` ⇒ "Owner"; no `password` ⇒ a temporary password the owner must change;
 * `ifMissing` ⇒ return `skipped` instead of refusing when the tenant already has an administrator.
 * `createTenant` ⇒ on a database with no tenant at all, create it first (`tenantCode`, default `main`; `tenantName`, default the code).
 * @bizcity-role CTR
 */
export interface FirstOwnerInput { tenantCode?: string; email?: string; fullName?: string; password?: string; ifMissing?: boolean; createTenant?: boolean; tenantName?: string; by: string }

/**
 * Result of `createFirstOwner`. `password` is shown once to the operator; `mustChangePassword` says whether the owner changes it
 * at the first sign-in. `skipped` ⇒ nothing was written (the tenant had an administrator and `ifMissing` was set); `password` is then empty.
 * @bizcity-role CTR
 */
export interface FirstOwnerResult {
  tenantId: string; tenantCode: string; userId: string; email: string; role: string;
  password: string; mustChangePassword: boolean; skipped: boolean;
  /** Same value as `password` when `mustChangePassword`, else empty. */
  temporaryPassword: string;
}

const REFUSAL: Record<FirstOwnerRefusal, (code: string) => AppError> = {
  TENANT_NOT_FOUND: (code) => Object.assign(Errors.notFound(`đơn vị "${code}"`), { details: { reason: 'TENANT_NOT_FOUND', remedy: 'Create the tenant first (app seed or setup), then run this command again.' } }),
  FIRST_OWNER_EXISTS: () => Errors.conflict('Đơn vị đã có người quản trị — thêm người khác bằng màn Người dùng (core.users.create)', { reason: 'FIRST_OWNER_EXISTS', remedy: 'In a setup script pass --if-missing to skip this step.' }),
  USER_EMAIL_TAKEN: () => Errors.conflict('Email này đã có trong đơn vị', { reason: 'USER_EMAIL_TAKEN' }),
};

/** The tenant to use: the code given, else the only tenant; several tenants and no code ⇒ validation error listing the codes. */
async function pickTenant(tx: Db, code: string | undefined): Promise<{ id: string; code: string; name: string } | null> {
  const q = tx.selectFrom('tenants').select(['id', 'code', 'name']);
  const rows = code ? await q.where('code', '=', code).execute() : await q.orderBy('id').limit(6).execute();
  if (!rows.length) return null;
  if (!code && rows.length > 1) {
    throw Errors.validation('Có nhiều đơn vị — chọn một bằng --tenant', { field: 'tenantCode', remedy: `--tenant ${rows.map((r) => r.code).join(' | ')}` });
  }
  const t = rows[0]!;
  return { id: String(t.id), code: String(t.code), name: String(t.name) };
}

/**
 * Create the first owner of a tenant in one transaction, or refuse with `FirstOwnerRefusal` (NOT_FOUND / CONFLICT). Writes one `users` row only.
 * Run with the migration role (deploy job, app setup script or `bizcity owner create`); it is not an action and is not exposed over HTTP or MCP.
 * @bizcity-role GRD DAT
 */
export async function createFirstOwner(db: Db, input: FirstOwnerInput): Promise<FirstOwnerResult> {
  const fullName = (input.fullName ?? 'Owner').trim();
  if (!fullName || fullName.length > 160) throw Errors.validation('Họ tên cần 1–160 ký tự', { field: 'fullName' });
  const code = input.tenantCode?.trim() || undefined;
  return db.transaction().execute(async (tx) => {
    let tenant = await pickTenant(tx, code);
    // [2026-12-28 06:10 PM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-02 — đơn vị đầu tiên của cài mới (vai migration, cùng giao dịch với người chủ)
    if (!tenant && input.createTenant) {
      const total = Number((await tx.selectFrom('tenants').select((e) => e.fn.countAll<number>().as('n')).executeTakeFirstOrThrow()).n);
      if (decideFirstTenant({ tenantFound: false, tenantsTotal: total, createTenant: true }) === 'create') {
        const newCode = code ?? 'main';
        if (!/^[a-z0-9][a-z0-9_-]{0,39}$/.test(newCode)) throw Errors.validation('Mã đơn vị: chữ thường, số, - hoặc _, tối đa 40 ký tự', { field: 'tenantCode' });
        const name = (input.tenantName ?? newCode).trim();
        if (!name || name.length > 160) throw Errors.validation('Tên đơn vị cần 1–160 ký tự', { field: 'tenantName' });
        const id = String(Number((await tx.selectFrom('tenants').select((e) => e.fn.max('id').as('m')).executeTakeFirst())?.m ?? 0) + 1);
        // [2026-12-28 11:00 PM Johnny Chu - Chu Hoàng Anh] OB-B1 — mã đơn vị đã biết TRƯỚC khi chèn: gắn đơn vị rồi mới INSERT (trigger của app trên tenants ghi bảng FORCE RLS; RLS đóng khi thiếu đơn vị, 0039)
        await enterTenant(tx, id);
        await tx.insertInto('tenants').values({ id, code: newCode, name } as never).execute();
        tenant = { id, code: newCode, name };
      }
    }
    const tenantCode = tenant?.code ?? code ?? '';
    const email = normEmail(input.email?.trim() || `owner@${tenantCode || 'tenant'}.local`);
    if (!/^[^@\s]{1,64}@[^@\s]+\.[^@\s]+$/.test(email) || email.length > 254) throw Errors.validation('Email không hợp lệ', { field: 'email' });
    if (tenant) await enterTenant(tx, tenant.id);
    const tenantId = tenant?.id ?? '';
    const activeAdmins = tenant ? (await activeAdminIds(tx, tenantId)).length : 0;
    const refusal = decideFirstOwner({
      tenantFound: Boolean(tenant), activeAdmins,
      emailTaken: tenant && !activeAdmins ? (await emailTaken(tx, tenantId, email)) !== null : false,
    });
    if (refusal === 'FIRST_OWNER_EXISTS' && input.ifMissing) {
      return { tenantId, tenantCode, userId: '', email: '', role: OWNER_ROLE, password: '', temporaryPassword: '', mustChangePassword: false, skipped: true };
    }
    if (refusal) throw REFUSAL[refusal](tenantCode || 'tenant');
    const minLength = await minLengthOf(tx, tenantId);
    const chosen = typeof input.password === 'string' && input.password !== '';
    if (chosen) {
      const rule = checkPassword(input.password, { email, tenantName: tenant!.name, minLength });
      if (rule) throw weakPassword(rule, minLength);
    }
    const password = chosen ? input.password! : generateTemporaryPassword({ email, tenantName: tenant!.name, minLength });
    const row = await tx.insertInto('users').values({
      tenant_id: tenantId, email, full_name: fullName, password_hash: await hashPassword(password), role: OWNER_ROLE,
      password_set_at: new Date(), must_change_password: !chosen, invited_by: input.by,
    }).returning('id').executeTakeFirstOrThrow();
    return {
      tenantId, tenantCode, userId: String(row.id), email, role: OWNER_ROLE,
      password, temporaryPassword: chosen ? '' : password, mustChangePassword: !chosen, skipped: false,
    };
  });
}

// [2026-12-29 11:36 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OPS-TENANT — đơn vị thứ hai trở đi + người dùng quyền hạn chế, CÙNG khuôn với bootstrap: vai migration, KHÔNG phải action,
//   không HTTP, không MCP (test chứng minh); mật khẩu tạm phải đổi ở lần đăng nhập đầu; mỗi lần thêm để lại một dòng audit_logs (không chứa mật khẩu).
const TENANT_CODE_RE = /^[a-z0-9][a-z0-9_-]{0,39}$/;
/** Permissions that let a user hand out rights; a role holding one of them is never added from the command line (owners invite those in the app). */
export const GRANTING_PERMISSIONS: readonly string[] = ['users:write', 'users:grant-any', 'roles:write']; // [2026-12-30 09:19 PM Johnny Chu - Chu Hoàng Anh] AUTHZ-A7 (ADR-0029)

/** Input of `addTenant`: a new tenant code (lower case, digits, - or _, up to 40) and an optional name. */
export interface AddTenantInput { code: string; name?: string; by: string }
/** Result of `addTenant`. */
export interface AddTenantResult { tenantId: string; tenantCode: string; name: string }

/**
 * Add one more tenant to an installed database (the first one comes from `createFirstOwner({ createTenant })`, i.e. bootstrap).
 * Migration role, deploy time; not an action, not over HTTP or MCP. Refuses an existing code (TENANT_EXISTS) and an empty database (NO_FIRST_TENANT).
 * Writes the tenant row and one audit row `core.tenant.add` in one transaction. Its owner is added next with `createFirstOwner({ tenantCode })`.
 * @bizcity-role GRD DAT
 */
export async function addTenant(db: Db, input: AddTenantInput): Promise<AddTenantResult> {
  const code = String(input.code ?? '').trim();
  if (!TENANT_CODE_RE.test(code)) throw Errors.validation('Mã đơn vị: chữ thường, số, - hoặc _, tối đa 40 ký tự', { field: 'code' });
  const name = (input.name ?? code).trim();
  if (!name || name.length > 160) throw Errors.validation('Tên đơn vị cần 1–160 ký tự', { field: 'name' });
  return db.transaction().execute(async (tx) => {
    const total = Number((await tx.selectFrom('tenants').select((e) => e.fn.countAll<number>().as('n')).executeTakeFirstOrThrow()).n);
    if (total === 0) throw Errors.validation('Chưa có đơn vị nào: đơn vị đầu tiên và người chủ của nó tạo bằng bootstrap', { reason: 'NO_FIRST_TENANT', remedy: 'Run `node ops.mjs bootstrap` first.' });
    if (await tx.selectFrom('tenants').select('id').where('code', '=', code).executeTakeFirst()) {
      throw Errors.conflict(`Đơn vị "${code}" đã có`, { reason: 'TENANT_EXISTS', remedy: 'Pick another code, or add a user to that tenant with `node ops.mjs user add`.' });
    }
    const id = String(Number((await tx.selectFrom('tenants').select((e) => e.fn.max('id').as('m')).executeTakeFirst())?.m ?? 0) + 1);
    await enterTenant(tx, id); // OB-B1: gắn đơn vị TRƯỚC khi chèn (trigger của app trên tenants)
    await tx.insertInto('tenants').values({ id, code, name } as never).execute();
    await writeAudit(tx, { tenantId: id, actor: input.by, action: 'core.tenant.add', objectType: 'tenant', objectId: id, after: { code, name } });
    return { tenantId: id, tenantCode: code, name };
  });
}

/** Why a role cannot be given from the command line: `ROLE_UNKNOWN` (not registered), `ROLE_TOO_STRONG` (an admin role, or one that grants rights), else null. */
export function addUserRoleRefusal(role: string): 'ROLE_UNKNOWN' | 'ROLE_TOO_STRONG' | null {
  if (role === OWNER_ROLE || role === 'admin') return 'ROLE_TOO_STRONG'; // the names themselves, even where the app has not registered `admin`
  if (!roleDef(role)) return 'ROLE_UNKNOWN';
  if (ADMIN_ROLES.has(role) || roleDef(role)?.admin) return 'ROLE_TOO_STRONG';
  const perms = rolePermissions(role) as Set<string>;
  return GRANTING_PERMISSIONS.some((p) => perms.has(p)) ? 'ROLE_TOO_STRONG' : null;
}

/** Input of `addUser`: tenant code, email, a registered role that grants no rights, optional full name. */
export interface AddUserInput { tenantCode: string; email: string; role: string; fullName?: string; by: string }
/** Result of `addUser`: the temporary password is returned once, for a sign-in file; it must be changed at the first sign-in. */
export interface AddUserResult { tenantId: string; tenantCode: string; userId: string; email: string; role: string; temporaryPassword: string; mustChangePassword: true }

/**
 * Add a user with a limited role to a tenant (migration role, deploy time; not an action, not over HTTP or MCP).
 * Refuses an unknown role, an admin role or one holding users:write / roles:write (ROLE_TOO_STRONG), a missing tenant, a taken email.
 * The user gets a temporary password and must change it at the first sign-in. Writes one audit row `core.user.add` (email and role, never the password).
 * @bizcity-role GRD DAT
 */
export async function addUser(db: Db, input: AddUserInput): Promise<AddUserResult> {
  const role = String(input.role ?? '').trim();
  const refusal = addUserRoleRefusal(role);
  if (refusal === 'ROLE_UNKNOWN') throw Errors.validation(`Vai "${role}" chưa đăng ký trong app`, { field: 'role', reason: 'ROLE_UNKNOWN', remedy: 'Use a role the app registers (registerRoles), for example viewer.' });
  if (refusal === 'ROLE_TOO_STRONG') {
    throw Errors.validation(`Vai "${role}" là vai quản trị hoặc cấp được quyền (users:write / roles:write): không thêm từ dòng lệnh`, { field: 'role', reason: 'ROLE_TOO_STRONG', remedy: 'Invite administrators in the app (core.users.invite + core.roles.assign) as the owner.' });
  }
  const fullName = (input.fullName ?? input.email ?? '').trim().slice(0, 160) || 'User';
  const code = String(input.tenantCode ?? '').trim();
  if (!code) throw Errors.validation('Cần mã đơn vị', { field: 'tenantCode' });
  return db.transaction().execute(async (tx) => {
    const tenant = await tx.selectFrom('tenants').select(['id', 'code', 'name']).where('code', '=', code).executeTakeFirst();
    if (!tenant) throw REFUSAL.TENANT_NOT_FOUND(code);
    await enterTenant(tx, String(tenant.id));
    const tenantId = String(tenant.id);
    const email = normEmail(String(input.email ?? '').trim());
    if (!/^[^@\s]{1,64}@[^@\s]+\.[^@\s]+$/.test(email) || email.length > 254) throw Errors.validation('Email không hợp lệ', { field: 'email' });
    if ((await emailTaken(tx, tenantId, email)) !== null) throw REFUSAL.USER_EMAIL_TAKEN(code);
    const minLength = await minLengthOf(tx, tenantId);
    const password = generateTemporaryPassword({ email, tenantName: String(tenant.name), minLength });
    const row = await tx.insertInto('users').values({
      tenant_id: tenantId, email, full_name: fullName, password_hash: await hashPassword(password), role,
      password_set_at: new Date(), must_change_password: true, invited_by: input.by,
    }).returning('id').executeTakeFirstOrThrow();
    await writeAudit(tx, { tenantId, actor: input.by, action: 'core.user.add', objectType: 'user', objectId: String(row.id), after: { email, role, mustChangePassword: true } });
    return { tenantId, tenantCode: code, userId: String(row.id), email, role, temporaryPassword: password, mustChangePassword: true };
  });
}
