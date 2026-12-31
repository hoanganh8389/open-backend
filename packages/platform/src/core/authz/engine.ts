// @bizcity-layer P permissions
// [2026-12-12 01:22 AM Johnny Chu - Chu Hoàng Anh] META-2 (bizcity-platform LCL-META) — TSDoc tiếng Anh cho API công khai còn thiếu mô tả + thẻ @bizcity-role; chỉ chú thích, không đổi hành vi (K0)
// [2026-11-05 06:30 PM Johnny Chu - Chu Hoàng Anh] PHASE-028 — W1 nền: bộ tính quyền thuần (ADR-0027 D5, 20-KIEN-TRUC §4): Cấm thắng, Cho gộp HOẶC chỉ trong lần gán chứa tài nguyên, Nới chỉ nới điều kiện, mẫu * không phủ quyền cao / quyền chưa duyệt, khoá API / trợ lý không nhận quyền cao
/**
 * authorize(input) — HÀM THUẦN: không đọc CSDL, không đọc đồng hồ (nhận `now`), không sinh ngẫu nhiên khi truyền `decisionId`.
 * Nạp lần gán / vai trò / sổ quyền là việc của store.ts; route / action gọi qua lớp tích hợp (W3).
 *
 *   0  quyền không có trong sổ → AUTHZ-PERM-UNKNOWN; 'removed' → AUTHZ-PERM-REMOVED
 *   1  quyền high + người gọi là khoá API / trợ lý → AUTHZ-HIGH-RISK-DELEGATION
 *   2  lần gán còn hiệu lực, đúng mục đích, phạm vi chứa vị trí tài nguyên (tài nguyên không có vị trí → mọi phạm vi đều chứa)
 *   3  luật khớp: đích danh luôn; mẫu * không phủ quyền high và quyền 'new' / 'changed' (chưa duyệt)
 *   4  có luật deny khớp ở BẤT KỲ lần gán sống nào → từ chối
 *   5  mỗi luật allow: điều kiện = mặc định của quyền ⊕ điều kiện luật; luật Cho nào đủ điều kiện → ĐƯỢC (muốn nới thì thêm một
 *      Cho có điều kiện rộng hơn — các lần gán sống đều chứa tài nguyên nên vẫn "cùng phạm vi"; D-AUTH-22 đã bỏ relax)
 *   6  không luật allow đạt → AUTHZ-CONDITION (kèm điều kiện trượt) hoặc AUTHZ-NO-ALLOW / AUTHZ-NOT-GRANTED-YET
 */
import { randomUUID } from 'node:crypto';
import { ADMIN_RECOVERY_PERMISSIONS, ADMIN_ROLES } from '../roles.js';
import {
  AUTHZ_REASONS, type AuthzAssignment, type AuthzCatalogEntry, type AuthzConditionKey, type AuthzConditions, type AuthzDecision,
  type AuthzMatch, type AuthzPrincipalKind, type AuthzPurpose, type AuthzResourceContext, type AuthzRole, type AuthzRule, type AuthzScope,
  type AuthzScopeResult,
} from './types.js';

/**
 * Subject of an authorization check: principal kind and id.
 * @bizcity-role CTR GRD
 */
export interface AuthzPrincipal { kind: AuthzPrincipalKind; id: string }

/**
 * Input to the authorization engine: principal, permission, purpose, resource context, time, authz version, permission catalog, roles and assignments.
 * @bizcity-role CTR GRD
 */
export interface AuthorizeInput {
  principal: AuthzPrincipal;
  permission: string;
  purpose?: AuthzPurpose;
  resource?: AuthzResourceContext;
  now: Date;
  authzVersion: number;
  /** Sổ quyền (Core + module) với trạng thái so bản chụp. */
  catalog: ReadonlyMap<string, AuthzCatalogEntry & { defaults?: AuthzConditions }>;
  assignments: readonly AuthzAssignment[];
  roles: ReadonlyMap<string, AuthzRole>;
  decisionId?: string;
}

// [2026-12-31 04:14 AM Johnny Chu - Chu Hoàng Anh] OB-L2 LEAN-CYCLE C1 — AuthzTraceStep nay khai ở types.ts; xuất lại ở đây để mọi chỗ nhập từ engine không đổi
import type { AuthzTraceStep } from './types.js';
export type { AuthzTraceStep };
/**
 * Authorization decision together with the step-by-step trace explaining how it was reached.
 * @bizcity-role CTR GRD
 */
export type AuthzExplained = AuthzDecision & { trace: AuthzTraceStep[] };

// ── mẫu quyền ─────────────────────────────────────────────────────────────────────────────────────────────────────────
// [2026-12-10 08:56 PM Johnny Chu - Chu Hoàng Anh] L-120 (DK-080 D11) — miễn: chỉ biên dịch mẫu quyền (chuỗi trong mã) thành RegExp, không đọc dữ liệu; không cần hạn / CACHE=off
const patternCache = new Map<string, RegExp>(); // kiem-dem: miễn — RegExp biên dịch từ mẫu quyền trong mã, không đọc dữ liệu
const isWildcard = (pattern: string): boolean => pattern.includes('*');
/**
 * `*` khớp `[a-z0-9-]*` trong một vế; không vượt dấu `:`.
 * @bizcity-role GRD
 */
export function matchPattern(pattern: string, permission: string): boolean {
  if (!isWildcard(pattern)) return pattern === permission;
  let re = patternCache.get(pattern);
  if (!re) {
    re = new RegExp(`^${pattern.split('*').map((p) => p.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('[a-z0-9-]*')}$`);
    patternCache.set(pattern, re);
  }
  return re.test(permission);
}

/**
 * Luật có áp cho quyền này không. Mẫu * của luật Cho / Nới không phủ quyền high hoặc quyền chưa duyệt (AUTHZ-03, AUTHZ-09);
 * luật Cấm dạng mẫu phủ MỌI quyền khớp — hạn chế phải chặt hơn, không lỏng hơn (vd Cấm *:*-cancel chặn cả quyền huỷ rủi ro cao).
 */
function ruleCovers(rule: AuthzRule, entry: AuthzCatalogEntry): boolean {
  // [2026-11-09 05:00 PM kiennt] PHASE-028 — giai đoạn 3.1: Cấm khớp quyền gốc (impliedBy) cũng phủ quyền kéo theo — cùng luật với auth.ts
  if (rule.effect === 'deny' && (entry.impliedBy ?? []).some((b) => matchPattern(rule.pattern, b))) return true;
  if (!matchPattern(rule.pattern, entry.key)) return false;
  if (!isWildcard(rule.pattern) || rule.effect === 'deny') return true;
  return entry.risk !== 'high' && (entry.status === 'active');
}

// ── phạm vi ───────────────────────────────────────────────────────────────────────────────────────────────────────────
/**
 * Separator (backslash) between unit codes in an org-unit path; subtree scopes match paths that start with `<path>\`.
 * @bizcity-role GRD FND
 */
export const ORG_PATH_SEP = '\\';
// [2026-12-31 03:30 PM Johnny Chu - Chu Hoàng Anh] OB-L4 ORG-UNITS — một khuôn cho id nơi của lần gán vai / ghế (0041): id số cũ và ULID của cây đơn vị catalog cùng qua
/**
 * Shape of a place id in a role assignment or a task seat (branch, warehouse, org unit): numeric ids and catalog ULIDs alike, matching the 0041 column check.
 * @bizcity-role GRD CTR
 */
export const SCOPE_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const located = (r?: AuthzResourceContext): boolean => !!(r && (r.branchId || r.warehouseId || r.orgPath));

/**
 * Check whether a scope (all, branch, warehouse or org unit, optionally subtree) contains the resource; resources with no location are always contained.
 * @bizcity-role GRD
 */
export function scopeContains(scope: AuthzScope, r?: AuthzResourceContext): boolean {
  if (scope.kind === 'all' || !located(r)) return true;
  switch (scope.kind) {
    case 'branch': return !!r!.branchId && r!.branchId === scope.id;
    case 'warehouse': return !!r!.warehouseId && r!.warehouseId === scope.id;
    // Đường dẫn đơn vị nối mã bằng \ từ gốc (branches.unit_path, 0174): cây con = bằng hoặc bắt đầu bằng `<path>\`.
    case 'org_unit': return !!r!.orgPath && (r!.orgPath === scope.path || (scope.subtree && r!.orgPath.startsWith(`${scope.path}${ORG_PATH_SEP}`)));
  }
}

function assignmentLive(a: AuthzAssignment, p: AuthzPrincipal, purpose: AuthzPurpose, now: Date): boolean {
  if (a.principalKind !== p.kind || a.principalId !== p.id || a.revokedAt) return false;
  if (a.validFrom && new Date(a.validFrom) > now) return false;
  if (a.validTo && new Date(a.validTo) <= now) return false;
  return a.purposes.includes(purpose);
}

// [2026-12-20 10:01 PM Johnny Chu - Chu Hoàng Anh] L1-04 — trần hạn mức của người cấp
/**
 * Largest amount this principal may approve with `permission`, over all live assignments: `null` = no limit, `undefined` = no allowing rule.
 * @bizcity-role GRD
 */
export function approvalLimit(input: Pick<AuthorizeInput, 'principal' | 'permission' | 'now' | 'authzVersion' | 'catalog' | 'assignments' | 'roles'>): number | null | undefined {
  const entry = input.catalog.get(input.permission);
  if (!entry) return undefined;
  let largest: number | undefined;
  for (const a of input.assignments) {
    if (!assignmentLive(a, input.principal, 'operate', input.now) && !assignmentLive(a, input.principal, 'approve', input.now)) continue;
    const role = input.roles.get(a.roleId);
    if (!role?.isActive) continue;
    for (const rule of role.rules.filter((r) => r.effect === 'allow' && ruleCovers(r, entry))) {
      const limits = [{ ...(entry.defaults ?? {}), ...(rule.conditions ?? {}) }.amount_max, entry.operation === 'approve' ? a.amountMax : null].filter((x): x is number => x != null);
      if (!limits.length) return null;
      largest = Math.max(largest ?? 0, Math.min(...limits));
    }
  }
  return largest;
}

// ── điều kiện ─────────────────────────────────────────────────────────────────────────────────────────────────────────
/** Việt Nam không có giờ mùa hè: ngày địa phương = UTC+7. "Trong ngày" tính theo giờ lập phiếu (Phụ lục F §15). */
const VN_OFFSET_MS = 7 * 3600_000;
const localDay = (d: Date): number => Math.floor((d.getTime() + VN_OFFSET_MS) / 86_400_000);
// [2026-11-09 03:00 PM kiennt] PHASE-028 — S028-16 (D-AUTH-22, PHASE-030 / 22 §3 #1–#3 đã duyệt 06/11): bỏ widen (Nới).

type CondFail = { condition: AuthzConditionKey; need: unknown; have: unknown };

/**
 * Kiểm điều kiện trên tài nguyên. Không có tài nguyên (kiểm trước cho menu / nút) → bỏ qua điều kiện.
 * Có tài nguyên mà thiếu trường điều kiện cần → TRƯỢT (đóng an toàn): bộ nạp tài nguyên phải nạp đủ trường.
 * @bizcity-role GRD
 */
export function checkConditions(c: AuthzConditions, r: AuthzResourceContext | undefined, p: AuthzPrincipal, now: Date): CondFail | null {
  if (!r) return null;
  const today = localDay(now);
  if (c.edit_window_days != null) {
    if (!r.createdAt) return { condition: 'edit_window_days', need: c.edit_window_days, have: null };
    const age = today - localDay(new Date(r.createdAt));
    if (age > c.edit_window_days) return { condition: 'edit_window_days', need: c.edit_window_days, have: age };
  }
  if (c.creator === 'self') {
    const me = `${p.kind}:${p.id}`;
    if (r.createdBy !== me) return { condition: 'creator', need: 'self', have: r.createdBy ?? null };
  }
  // [2026-12-29 10:24 PM Johnny Chu - Chu Hoàng Anh] AUTHZ-A3 — bộ tính chưa biết chi nhánh của người lập: `branch` (hay giá trị lạ) mà cho qua là cấp rộng hơn luật đã ghi ⇒ từ chối
  if (c.creator != null && c.creator !== 'self' && c.creator !== 'all') return { condition: 'creator', need: c.creator, have: null };
  if (c.amount_max != null) {
    if (r.amount == null || r.amount > c.amount_max) return { condition: 'amount_max', need: c.amount_max, have: r.amount ?? null };
  }
  if (c.view_window_days != null) {
    if (!r.docDate) return { condition: 'view_window_days', need: 'docDate', have: null };
    const back = today - localDay(new Date(r.docDate)); // dương = quá khứ
    if (back > c.view_window_days) return { condition: 'view_window_days', need: c.view_window_days, have: back };
  }
  return null;
}

// ── tính ──────────────────────────────────────────────────────────────────────────────────────────────────────────────
const DEFAULT_STEP_UP_MINUTES = 5;

/**
 * Evaluate a permission against catalog, delegation risk, live assignments, deny and allow rules and conditions; return the decision with a full trace.
 * @bizcity-role GRD TRS
 */
export function explain(input: AuthorizeInput): AuthzExplained {
  const { principal, permission, resource, now, catalog } = input;
  const purpose = input.purpose ?? 'operate';
  const trace: AuthzTraceStep[] = [];
  const decisionId = input.decisionId ?? `dz_${randomUUID()}`;
  const done = (allowed: boolean, reasonCode: AuthzDecision['reasonCode'], extra: Partial<AuthzDecision> = {}): AuthzExplained =>
    ({ allowed, reasonCode, decisionId, authzVersion: input.authzVersion, matched: [], ...extra, trace });

  const entry = catalog.get(permission);
  if (!entry) { trace.push({ ok: false, step: 'catalog', detail: `quyền ${permission} không có trong sổ` }); return done(false, AUTHZ_REASONS.UNKNOWN); }
  if (entry.status === 'removed') { trace.push({ ok: false, step: 'catalog', detail: `quyền ${permission} đã ngừng` }); return done(false, AUTHZ_REASONS.REMOVED); }
  trace.push({ ok: true, step: 'catalog', detail: `${permission} · rủi ro ${entry.risk ?? 'low'} · ${entry.status}` });

  if (entry.risk === 'high' && principal.kind !== 'user') {
    trace.push({ ok: false, step: 'delegation', detail: `${principal.kind} không nhận quyền rủi ro cao` });
    return done(false, AUTHZ_REASONS.HIGH_RISK_DELEGATION);
  }

  const live = input.assignments.filter((a) => assignmentLive(a, principal, purpose, now) && a.scopes.some((s) => scopeContains(s, resource)));
  trace.push({ ok: live.length > 0, step: 'assignments', detail: live.length ? `lần gán chứa tài nguyên, mục đích ${purpose}: ${live.map((a) => a.id).join(', ')}` : `không lần gán nào chứa tài nguyên với mục đích ${purpose}` });
  if (!live.length) return done(false, AUTHZ_REASONS.NO_ASSIGNMENT);

  type Hit = { a: AuthzAssignment; role: AuthzRole; rule: AuthzRule };
  const hits: Hit[] = [];
  let onlyUnreviewed = false;
  for (const a of live) {
    const role = input.roles.get(a.roleId);
    if (!role?.isActive) continue;
    for (const rule of role.rules) {
      if (ruleCovers(rule, entry)) hits.push({ a, role, rule });
      else if (matchPattern(rule.pattern, entry.key) && rule.effect === 'allow') onlyUnreviewed = true;
    }
  }
  const match = (h: Hit): AuthzMatch => ({ assignmentId: h.a.id, roleId: h.role.id, ruleId: h.rule.id });

  const deny = hits.find((h) => h.rule.effect === 'deny');
  // [2026-12-29 10:13 PM Johnny Chu - Chu Hoàng Anh] AUTHZ-A2 — quyền khôi phục của vai quản trị giữ ở cả đơn vị: luật Cấm không gỡ (cùng luật với auth.ts › subtractDenied)
  const kept = deny && hits.some((h) => h.rule.effect === 'allow' && h.role.kind === 'system' && ADMIN_ROLES.has(h.role.code) && ADMIN_RECOVERY_PERMISSIONS.has(entry.key) && h.a.scopes.some((s) => s.kind === 'all'));
  if (deny && kept) trace.push({ ok: true, step: 'deny', detail: `luật Cấm ${deny.rule.pattern} không gỡ quyền khôi phục của vai quản trị` });
  if (deny && !kept) {
    trace.push({ ok: false, step: 'deny', detail: `luật Cấm ${deny.rule.pattern} của vai trò ${deny.role.code}` });
    return done(false, AUTHZ_REASONS.DENIED_BY_RULE, { matched: [match(deny)] });
  }

  let firstFail: CondFail | null = null;
  let largest: CondFail | null = null; // [2026-12-20 09:50 PM Johnny Chu - Chu Hoàng Anh] L1-04 (ADR-0021 D3) — báo hạn mức LỚN NHẤT người gọi đang có
  for (const h of hits.filter((x) => x.rule.effect === 'allow')) {
    const cond: AuthzConditions = { ...(entry.defaults ?? {}), ...(h.rule.conditions ?? {}) };
    // [2026-12-20 09:50 PM Johnny Chu - Chu Hoàng Anh] L1-04 (ADR-0021 D3) — hạn mức hiệu lực = số nhỏ hơn giữa luật và lần gán (chỉ quyền duyệt)
    if (entry.operation === 'approve' && h.a.amountMax != null) cond.amount_max = cond.amount_max == null ? h.a.amountMax : Math.min(cond.amount_max, h.a.amountMax);
    const fail = checkConditions(cond, resource, principal, now);
    if (!fail) {
      // [2026-12-20 08:35 PM Johnny Chu - Chu Hoàng Anh] L1-03 (ADR-0021 D2 / D4) — sau khi luật cho phép; thiếu mã người lập ⇒ đóng
      if (entry.separation === 'not_creator' && resource) {
        const me = `${principal.kind}:${principal.id}`;
        const why = principal.kind !== 'user' ? 'khoá API / trợ lý không làm người thứ hai'
          : !resource.createdBy ? 'thiếu mã người lập' : resource.createdBy === me || resource.alsoMadeBy?.includes(me) ? 'người lập không tự duyệt' : null;
        if (why) {
          trace.push({ ok: false, step: 'separation', detail: why });
          return done(false, AUTHZ_REASONS.SEPARATION, { matched: [match(h)] });
        }
      }
      trace.push({ ok: true, step: 'allow', detail: `luật Cho ${h.rule.pattern} của vai trò ${h.role.code}` });
      const stepUp = cond.step_up_minutes ?? (entry.risk === 'high' ? entry.stepUp ?? DEFAULT_STEP_UP_MINUTES : undefined);
      return done(true, AUTHZ_REASONS.ALLOW, { matched: [match(h)], ...(stepUp ? { stepUpMinutes: stepUp } : {}) });
    }
    trace.push({ ok: false, step: 'condition', detail: `luật Cho ${h.rule.pattern} (${h.role.code}) trượt điều kiện ${fail.condition}: cần ${JSON.stringify(fail.need)}, có ${JSON.stringify(fail.have)}` });
    firstFail ??= fail;
    if (fail.condition === 'amount_max' && (!largest || (fail.need as number) > (largest.need as number))) largest = fail;
  }
  if (firstFail?.condition === 'amount_max' && largest) firstFail = largest;
  if (firstFail) return done(false, AUTHZ_REASONS.CONDITION, { failed: firstFail });
  if (onlyUnreviewed) {
    trace.push({ ok: false, step: 'allow', detail: 'chỉ có luật mẫu * khớp, nhưng quyền rủi ro cao hoặc chưa duyệt cần cấp đích danh' });
    return done(false, AUTHZ_REASONS.NOT_GRANTED_YET);
  }
  trace.push({ ok: false, step: 'allow', detail: 'không luật Cho nào khớp' });
  return done(false, AUTHZ_REASONS.NO_ALLOW);
}

/**
 * Decide whether a principal holds a permission for a resource; returns the `AuthzDecision` from `explain` without the trace.
 * @bizcity-role GRD
 */
export function authorize(input: AuthorizeInput): AuthzDecision {
  const { trace: _trace, ...decision } = explain(input);
  return decision;
}

/**
 * Nhiều quyền một lần (menu, nút): cùng hàm với gọi lẻ — kết quả bằng nhau theo định nghĩa (T028-18).
 * @bizcity-role GRD
 */
export function batchAuthorize(input: Omit<AuthorizeInput, 'permission'>, permissions: readonly string[]): Map<string, AuthzDecision> {
  return new Map(permissions.map((permission) => [permission, authorize({ ...input, permission })]));
}

// [2026-12-29 03:38 AM Johnny Chu - Chu Hoàng Anh] OB03-R2c — điều kiện người lập hiệu lực cho một danh sách: hỏi explain hai lần (dòng của mình / của người khác), không chép luật khớp
/**
 * Which rows by creator the given assignments allow for one permission, wherever they hold (their places are ignored; filter places separately):
 * `any` every creator, `self` only rows the principal made, `not_self` only rows made by others (separation of duty), `none` no row.
 * Answered by asking `explain` about a row of the principal and a row of someone else, with the other conditions met, so a list filtered with it
 * agrees with `requireDocument` on the creator.
 * @bizcity-role GRD
 */
export type CreatorLimit = 'any' | 'self' | 'not_self' | 'none';
/**
 * See `CreatorLimit`. Same input as `explain` without the resource.
 * @bizcity-role GRD
 */
export function creatorLimit(input: Omit<AuthorizeInput, 'resource'>): CreatorLimit {
  const me = `${input.principal.kind}:${input.principal.id}`;
  const at = input.now.toISOString();
  const assignments = input.assignments.map((a) => ({ ...a, scopes: [{ kind: 'all' as const }] }));
  const ask = (createdBy: string) => explain({ ...input, assignments, resource: { createdBy, createdAt: at, docDate: at, amount: 0 } }).allowed;
  const mine = ask(me), others = ask(`${me}#other`);
  return mine && others ? 'any' : mine ? 'self' : others ? 'not_self' : 'none';
}

// [2026-12-29 04:04 AM Johnny Chu - Chu Hoàng Anh] OB03-R2-VW — dòng nào của danh sách bộ tính cho xem: theo người lập VÀ tuổi ngày chứng từ (view_window_days), hỏi explain, không chép luật
/**
 * What one side of a list may see: `null` no row; otherwise rows whose document date is at most `docMaxAgeDays` days back (null = any date).
 * @bizcity-role CTR GRD
 */
export type ListSide = { docMaxAgeDays: number | null } | null;
const DAY_MS = 86_400_000, AGE_CAP = 36_600;
/**
 * Which rows a list may show for one permission, wherever the assignments hold (filter places separately), split by creator: `mine` for rows the
 * principal made, `others` for the rest. Each side says the oldest document date allowed. Answered only by asking `explain` about probe rows that
 * carry the same fields as the real ones (`has`): a row without a document date or creation time is judged as the engine judges it, so a list
 * filtered with this agrees with `requireDocument`. The age bound is found by bisection over whole local days.
 * @bizcity-role GRD
 */
export function listLimits(input: Omit<AuthorizeInput, 'resource'>, has: { createdAt: boolean; docDate: boolean }): { mine: ListSide; others: ListSide } {
  const me = `${input.principal.kind}:${input.principal.id}`;
  const assignments = input.assignments.map((a) => ({ ...a, scopes: [{ kind: 'all' as const }] }));
  const today = localDay(input.now);
  const dayIso = (day: number) => new Date(day * DAY_MS - VN_OFFSET_MS + DAY_MS / 2).toISOString();
  const ok = (createdBy: string, age: number) => explain({ ...input, assignments, resource: { createdBy, amount: 0,
    ...(has.createdAt ? { createdAt: input.now.toISOString() } : {}), ...(has.docDate ? { docDate: dayIso(today - age) } : {}) } }).allowed;
  const side = (createdBy: string): ListSide => {
    if (!ok(createdBy, 0)) return null;
    if (!has.docDate || ok(createdBy, AGE_CAP)) return { docMaxAgeDays: null };
    let lo = 0, hi = AGE_CAP; // ok(lo) && !ok(hi)
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (ok(createdBy, mid)) lo = mid; else hi = mid; }
    return { docMaxAgeDays: lo };
  };
  return { mine: side(me), others: side(`${me}#other`) };
}
/**
 * The local day (as `YYYY-MM-DD`) that is `ageDays` before `now`, in the same calendar the engine uses for `view_window_days`.
 * @bizcity-role GRD
 */
export function localDayBefore(now: Date, ageDays: number): string {
  return new Date((localDay(now) - ageDays) * DAY_MS).toISOString().slice(0, 10);
}

/**
 * Phạm vi được phép cho truy vấn báo cáo / xuất: hợp các phạm vi của lần gán sống có luật Cho khớp (không điều kiện tài nguyên),
 * trừ khi có luật Cấm khớp: Cấm ở BẤT KỲ nơi nào cũng làm rỗng cả kết quả (hàm thuần, không có cây đơn vị để loại đúng nơi). Route gọi `allowedScope`. Route dùng `requested ∩ allowed`; rỗng là rỗng — không bao giờ "rỗng = tất cả".
 * @bizcity-role GRD
 */
export function scopeOf(input: Omit<AuthorizeInput, 'resource'>): AuthzScopeResult {
  const purpose = input.purpose ?? 'report';
  const entry = input.catalog.get(input.permission);
  const none: AuthzScopeResult = { all: false, branchIds: [], warehouseIds: [], orgPaths: [] };
  if (!entry || entry.status === 'removed') return none;
  if (entry.risk === 'high' && input.principal.kind !== 'user') return none;
  const live = input.assignments.filter((a) => assignmentLive(a, input.principal, purpose, input.now));
  const granting: AuthzAssignment[] = [];
  for (const a of live) {
    const role = input.roles.get(a.roleId);
    if (!role?.isActive) continue;
    const rules = role.rules.filter((r) => ruleCovers(r, entry));
    if (rules.some((r) => r.effect === 'deny')) return none;
    if (rules.some((r) => r.effect === 'allow')) granting.push(a);
  }
  const scopes = granting.flatMap((a) => a.scopes);
  if (scopes.some((s) => s.kind === 'all')) return { all: true };
  const pick = <K extends AuthzScope['kind']>(k: K) => scopes.filter((s): s is Extract<AuthzScope, { kind: K }> => s.kind === k);
  return {
    all: false,
    branchIds: [...new Set(pick('branch').map((s) => s.id))],
    warehouseIds: [...new Set(pick('warehouse').map((s) => s.id))],
    orgPaths: [...new Set(pick('org_unit').map((s) => s.path))],
  };
}
