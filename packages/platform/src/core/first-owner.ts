// @bizcity-layer P permissions
// [2026-12-27 01:35 PM Johnny Chu - Chu Hoàng Anh] L-257 — tài khoản chủ đầu tiên của một đơn vị, tạo lúc triển khai (vai migration, `bizcity owner create`).
//   Trước: bản cài mới không có đường nào ra người quản trị đầu tiên — core.users.create đòi step-up (khoá dev / API không có mật khẩu),
//   tự đăng ký tắt và không cấp được vai chủ ⇒ app tự viết seed riêng (open-ketoan: mật khẩu mặc định cố định) hoặc ghi tay vào bảng users (open-kiot).
/**
 * First owner of a tenant, created at deploy time with the migration role (`bizcity owner create`).
 *
 * The rule is the pure function `decideFirstOwner`: the tenant must exist, must have no active administrator yet
 * (after that, people are added with `core.users.create` from the app), and the email must be free.
 * The password is a core temporary password (`generateTemporaryPassword`), returned once and never stored in clear;
 * the owner must change it at the first sign-in (`must_change_password`).
 */
import type { Db } from '../db/client.js';
import { normEmail } from './security/auth-policy.js';
import { hashPassword } from './security/password.js';
import { enterTenant } from './auth-session.js';
import { emailTaken, minLengthOf } from './auth-token-actions.js';
import { AppError, Errors } from './errors.js';
import { OWNER_ROLE } from './roles.js';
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

/**
 * Input of `createFirstOwner`: tenant code, owner email and full name, and who ran it (kept in `users.invited_by`).
 * @bizcity-role CTR
 */
export interface FirstOwnerInput { tenantCode: string; email: string; fullName: string; by: string }

/**
 * Result of `createFirstOwner`. `temporaryPassword` is shown once to the operator; the owner changes it at the first sign-in.
 * @bizcity-role CTR
 */
export interface FirstOwnerResult { tenantId: string; tenantCode: string; userId: string; email: string; role: string; temporaryPassword: string }

const REFUSAL: Record<FirstOwnerRefusal, (code: string) => AppError> = {
  TENANT_NOT_FOUND: (code) => Object.assign(Errors.notFound(`đơn vị "${code}"`), { details: { reason: 'TENANT_NOT_FOUND', remedy: 'Create the tenant first (app seed or setup), then run this command again.' } }),
  FIRST_OWNER_EXISTS: () => Errors.conflict('Đơn vị đã có người quản trị — thêm người khác bằng màn Người dùng (core.users.create)', { reason: 'FIRST_OWNER_EXISTS' }),
  USER_EMAIL_TAKEN: () => Errors.conflict('Email này đã có trong đơn vị', { reason: 'USER_EMAIL_TAKEN' }),
};

/**
 * Create the first owner of a tenant in one transaction, or refuse with `FirstOwnerRefusal` (NOT_FOUND / CONFLICT). Writes one `users` row only.
 * Run with the migration role (deploy job or `bizcity owner create`); it is not an action and is not exposed over HTTP or MCP.
 * @bizcity-role GRD DAT
 */
export async function createFirstOwner(db: Db, input: FirstOwnerInput): Promise<FirstOwnerResult> {
  const email = normEmail(input.email);
  if (!/^[^@\s]{1,64}@[^@\s]+\.[^@\s]+$/.test(email) || email.length > 254) throw Errors.validation('Email không hợp lệ', { field: 'email' });
  const fullName = input.fullName.trim();
  if (!fullName || fullName.length > 160) throw Errors.validation('Họ tên cần 1–160 ký tự', { field: 'fullName' });
  return db.transaction().execute(async (tx) => {
    const tenant = await tx.selectFrom('tenants').select(['id', 'name']).where('code', '=', input.tenantCode).executeTakeFirst();
    if (tenant) await enterTenant(tx, String(tenant.id));
    const tenantId = tenant ? String(tenant.id) : '';
    const refusal = decideFirstOwner({
      tenantFound: Boolean(tenant),
      activeAdmins: tenant ? (await activeAdminIds(tx, tenantId)).length : 0,
      emailTaken: tenant ? (await emailTaken(tx, tenantId, email)) !== null : false,
    });
    if (refusal) throw REFUSAL[refusal](input.tenantCode);
    const temporaryPassword = generateTemporaryPassword({ email, tenantName: String(tenant!.name), minLength: await minLengthOf(tx, tenantId) });
    const row = await tx.insertInto('users').values({
      tenant_id: tenantId, email, full_name: fullName, password_hash: await hashPassword(temporaryPassword), role: OWNER_ROLE,
      password_set_at: new Date(), must_change_password: true, invited_by: input.by,
    }).returning('id').executeTakeFirstOrThrow();
    return { tenantId, tenantCode: input.tenantCode, userId: String(row.id), email, role: OWNER_ROLE, temporaryPassword };
  });
}
