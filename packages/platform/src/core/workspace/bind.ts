// @bizcity-layer P actions
// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-21 07:28 PM Johnny Chu - Chu Hoàng Anh] WSF-1 (ADR-0024) — W1: binds an existing action to one seat (YC-L1-BL23-1)
import { WORKSPACE_REASONS as R } from '@bizcity/contracts';
import { sql, type RawBuilder } from 'kysely';
import type { Db } from '../../db/client.js';
import type { ActionContext } from '../actions.js';
import { listModulePermissions, type AuthContext, type Permission } from '../auth.js';
import { AUTHZ_PURPOSES, type AuthzPurpose, type AuthzResourceContext, type AuthzScope } from '../authz/types.js';
import { masterdataFor } from '../masterdata-port.js';
import { listLimits, localDayBefore, type ListSide } from '../authz/engine.js';
import { permissionCatalog } from '../authz/scope.js';
import { openWorkspace, requireSeatAccess, requireSeatOf, seatScope, seatWhere, workspaceError, type PlaceColumns, type ServerSeat, type UnitIndex, type Workspace } from './seats.js';

/**
 * The seat an action runs with, as seen by its handler.
 * @bizcity-role CTR GRD
 */
export interface BoundSeat {
  readonly id: string; readonly role: string; readonly place: { type: string; id?: string | undefined };
  /** Branch codes the seat covers; null = every branch. */
  readonly branchCodes: readonly string[] | null;
  can(p: Permission): boolean;
  require(p: Permission, resource: AuthzResourceContext, purpose?: AuthzPurpose): Promise<void>;
  readonly workspace: Workspace;
}

const checked = new WeakSet<object>();
/**
 * Whether the handler running in this transaction has limited itself to a place.
 * @bizcity-role GRD
 */
export const placeChecked = (trx: object): boolean => checked.has(trx);
// [2026-12-31 04:03 PM Johnny Chu - Chu Hoàng Anh] OB-L4 ORG-UNITS — một handler tự kiểm nơi bằng requireDocument (không ghế) hoặc bộ lọc dòng có thể null (khoá API, phiên không có danh sách vai)
/**
 * Record that the handler running in `trx` has limited itself to a place by its own row check, and pass `value` through.
 * @bizcity-role GRD
 */
export function markPlaceChecked<T>(trx: object, value?: T): T { checked.add(trx); return value as T; }

/**
 * Look the named seat up among the caller's own live seats and check that THIS seat carries the action's permission. `more` are further permissions the handler may ask about with `can`.
 * @bizcity-role GRD
 */
export async function bindSeat(trx: Db, auth: AuthContext, seatId: string, permission: string, more: readonly string[] = []): Promise<BoundSeat> {
  const ws = await openWorkspace(trx, auth, { seat: seatId });
  const seat = requireSeatOf(ws);
  const known = new Map<string, boolean>();
  for (const p of new Set([...auth.permissions, permission, ...more])) known.set(p, await seatHas(ws, seat, p));
  if (permission !== 'public' && permission !== 'core:signed-in' && !known.get(permission)) throw workspaceError('forbidden', R.NOT_ALLOWED, `Ghế ${seat.roleLabel} không có quyền ${permission} — chọn ghế khác`, { seat: seat.id, permission });
  return { id: seat.id, role: seat.role, place: seat.place, branchCodes: seat.branchCodes, workspace: ws, can: (p) => known.get(p) ?? false,
    require: async (p, resource, purpose) => { await requireSeatAccess(ws, p, resource, purpose); checked.add(trx); } };
}
/** An unknown scope counts as held: the handler's own check then reports that the scope cannot be computed, instead of a plain "not allowed". */
async function seatHas(ws: Workspace, seat: ServerSeat, p: string): Promise<boolean> {
  for (const purpose of AUTHZ_PURPOSES) if ((await seatScope(ws, seat, p, purpose)).kind !== 'empty') return true;
  return false;
}
/**
 * The seat gate of one action call. For an action that does not declare `seat`, a named seat only narrows what the person's usual rights already opened.
 * For one that does, the right may come from the seat itself, at the seat's places. `branchCodes` null = no limit from seats.
 * @bizcity-role GRD
 */
export async function seatGate(trx: Db, auth: AuthContext, def: { id: string; permission: string; seat?: 'required' | 'optional' }, seatId?: string): Promise<{ seat: BoundSeat | null; branchCodes: readonly string[] | null }> {
  if (seatId) {
    const module = def.id.split('.')[0]!;
    const seat = await bindSeat(trx, auth, seatId, def.permission, def.seat ? listModulePermissions().filter((p) => p.module === module).map((p) => p.key) : []);
    return { seat, branchCodes: seat.branchCodes };
  }
  if (def.seat === 'required') throw workspaceError(auth.kind === 'user' ? 'validation' : 'forbidden', R.SEAT_REQUIRED, 'Chọn ghế thực hiện việc này rồi gửi lại');
  if (!def.seat || auth.kind !== 'user' || auth.permissions.has(def.permission as Permission)) return { seat: null, branchCodes: null };
  const ws = await openWorkspace(trx, auth), holding: ServerSeat[] = [];
  for (const s of ws.seats) if (await seatHas(ws, s, def.permission)) holding.push(s);
  if (!holding.length) throw workspaceError('forbidden', ws.seats.some((s) => s.selectable) ? R.NOT_ALLOWED : R.NO_SEAT, 'Bạn không có ghế nào làm được việc này');
  return { seat: null, branchCodes: holding.some((s) => s.selectable && !s.branchCodes) ? null : [...new Set(holding.flatMap((s) => s.branchCodes ?? []))] };
}

// [2026-12-27 06:05 PM Johnny Chu - Chu Hoàng Anh] BL-29 — ghế đang ngồi cho bằng chứng, không thu hẹp quyền
/**
 * The seat the person says they sit in, checked against their own live seats, for the evidence only (header `x-bizcity-sitting-seat`).
 * Returns the core seat id, or the reason it is not one of theirs now. Never throws for a bad seat; never narrows rights.
 * @bizcity-role GRD
 */
export async function sittingSeat(trx: Db, auth: AuthContext, asked: string): Promise<{ id: string } | { issue: string }> {
  if (auth.kind !== 'user') return { issue: R.NO_SEAT };
  const ws = await openWorkspace(trx, auth, { seat: asked });
  return ws.current ? { id: ws.current.id } : { issue: ws.issue ?? R.SEAT_UNKNOWN };
}

/**
 * The filter for a module's own list, search, file export or assistant answer: put it in the query before totals, sorting and limits.
 * With a seat on the call it covers that seat; without one, every live seat of the person (a row reached twice still counts once).
 * `empty` means the person may see nothing here. When the scope cannot be computed it throws `NOT_READY` instead of answering with an empty list.
 * @bizcity-role GRD DAT
 */
export async function workspaceWhere(ctx: Pick<ActionContext, 'seat' | 'data' | 'legacyAuth'>, permission: Permission, columns: PlaceColumns | readonly PlaceColumns[], purpose: AuthzPurpose = 'operate'): Promise<{ empty: boolean; where: RawBuilder<boolean> }> {
  // An API key has no seats: its right covers the whole tenant or nothing, as everywhere else in the core.
  if (ctx.legacyAuth.kind !== 'user') { if (!ctx.legacyAuth.permissions.has(permission)) throw workspaceError('forbidden', R.NOT_ALLOWED, `Khoá này không có quyền ${permission}`); return { empty: false, where: sql<boolean>`true` }; }
  const ws = ctx.seat?.workspace ?? await openWorkspace(ctx.data.tx, ctx.legacyAuth);
  const seats = ctx.seat ? [requireSeatOf(ws)] : ws.seats, parts: RawBuilder<boolean>[] = [];
  for (const s of seats) { const scope = await seatScope(ws, s, permission, purpose); if (scope.kind !== 'empty') parts.push(seatWhere(scope, columns)); }
  checked.add(ctx.data.tx);
  return { empty: !parts.length, where: parts.length ? sql<boolean>`(${sql.join(parts, sql` OR `)})` : sql<boolean>`false` };
}

// [2026-12-31 03:49 PM Johnny Chu - Chu Hoàng Anh] OB-L4 ORG-UNITS — mọi nút trong cây con của từng đường dẫn đơn vị người này giữ (cả lần gán Cấm), hỏi nhà cấp MASTERDATA một lần.
//   Không có nhà cấp ⇒ chỉ mục rỗng (lần gán theo nút cũng không có phạm vi ⇒ không thấy gì); nhà cấp không nêu unitIds ⇒ seatWhere báo NOT_READY.
async function unitIndex(ws: Workspace): Promise<UnitIndex> {
  const scopes = ws.snapshot.assignments.flatMap((a) => a.scopes).filter((s): s is Extract<AuthzScope, { kind: 'org_unit' }> => s.kind === 'org_unit');
  if (!scopes.length) return new Map();
  const info = await masterdataFor(ws.conn, ws.tenantId, 'core.collection.list')?.orgScopes({ branch: [], warehouse: [], orgUnit: [...new Set(scopes.map((s) => s.id))] });
  const out = new Map<string, string[]>();
  for (const s of scopes) { const ids = info?.orgUnit[s.id]?.unitIds; if (ids) out.set(s.path, [...new Set([...(out.get(s.path) ?? []), ...ids])]); }
  return out;
}

// [2026-12-31 05:44 PM Johnny Chu - Chu Hoàng Anh] OB-L4 ORG-UNITS #1350 — hai hàm phụ của collectionWhere (giữ hàm đó nhỏ)
/** Units of the caller's org-unit seats, only when the collection places rows at a unit. */
const unitsFor = (ws: Workspace, place: PlaceColumns | undefined): Promise<UnitIndex> | undefined => (place?.orgUnit ? unitIndex(ws) : undefined);
/** A seat whose scope is the whole tenant with no exception: it needs no row filter. */
const wholeTenant = (scope: Awaited<ReturnType<typeof seatScope>>): boolean => scope.kind === 'all' && !scope.except.branchIds.length && !scope.except.warehouseIds.length && !scope.except.orgPaths.length;

// [2026-12-29 03:42 AM Johnny Chu - Chu Hoàng Anh] OB03-R2c — lọc danh sách collection: nơi (như workspaceWhere) VÀ người lập (creatorLimit của từng ghế)
/**
 * Like `workspaceWhere`, and each seat also keeps only the rows its rules allow by creator (`creatorLimit`): a seat whose rule says `creator: self`
 * sees only rows whose `creatorColumn` is the caller. Without `place` a seat that covers the whole tenant sees every row and a branch seat none,
 * as `requireDocument` decides for a row with no place. Returns null when no row filter applies: an API key or a session without its role list,
 * which `requireDocument` also judges by its permission set alone, or a seat that sees every row of the tenant.
 * With `docDate` (a `date` column) each seat also keeps only rows whose document date is within the rule's `view_window_days` (`listLimits`);
 * `createdAt` says the rows carry a creation time, so the probes match what `get` sees.
 * @bizcity-role GRD DAT
 */
// [2027-01-02 08:16 PM Johnny Chu - Chu Hoàng Anh] OB-L4 L-432 (chủ duyệt (a) 2027-01-02) — thao tác trên MỘT dòng của collection có access dùng đúng bộ lọc của danh sách (chính sách ghế): ghế chỉ có vai chính
//   mà app không khai definePrimarySeatPolicy ⇒ bộ lọc false ⇒ từ chối (fail closed, ADR-0024), như danh sách không có dòng đó. Bộ tính quyền chung (engine) không đổi.
/**
 * Refuse an action on one stored row of a collection when the caller's list (`collectionWhere` with the same permission) would not contain it.
 * `inList` runs the query for that row with the given condition. No filter (API key, a seat over the whole tenant) ⇒ nothing to check.
 * @bizcity-role GRD
 */
export async function requireCollectionRow(ctx: Pick<ActionContext, 'seat' | 'data' | 'legacyAuth'>, permission: Permission, opts: { place?: PlaceColumns; creatorColumn: string; docDate?: string; createdAt?: boolean }, inList: (where: RawBuilder<boolean>) => Promise<boolean>): Promise<void> {
  const where = await collectionWhere(ctx, permission, opts);
  if (where === null || await inList(where)) return;
  throw workspaceError('forbidden', R.OUT_OF_SCOPE, 'Dòng này không nằm trong danh sách bạn được xem theo ghế làm việc — hỏi quản trị giao nơi (vai theo chi nhánh / đơn vị) cho bạn');
}

export async function collectionWhere(ctx: Pick<ActionContext, 'seat' | 'data' | 'legacyAuth'>, permission: Permission, opts: { place?: PlaceColumns; creatorColumn: string; docDate?: string; createdAt?: boolean }, purpose: AuthzPurpose = 'operate'): Promise<RawBuilder<boolean> | null> {
  const auth = ctx.legacyAuth;
  if (auth.kind !== 'user' || !auth.roles) return null;
  const ws = ctx.seat?.workspace ?? await openWorkspace(ctx.data.tx, auth);
  const seats = ctx.seat ? [requireSeatOf(ws)] : ws.seats, parts: RawBuilder<boolean>[] = [];
  const me = `user:${ws.userId}`, col = sql.ref(opts.creatorColumn);
  const units = await unitsFor(ws, opts.place); // [2026-12-31 03:49 PM Johnny Chu - Chu Hoàng Anh] OB-L4 ORG-UNITS
  const base = { principal: { kind: 'user' as const, id: ws.userId }, permission, purpose, now: ws.now, authzVersion: ws.snapshot.authzVersion, catalog: await permissionCatalog(), roles: ws.snapshot.roles };
  for (const s of seats) {
    const scope = await seatScope(ws, s, permission, purpose);
    if (scope.kind === 'empty') continue;
    // [2026-12-29 04:04 AM Johnny Chu - Chu Hoàng Anh] OB03-R2-VW — người lập + tuổi ngày chứng từ của từng ghế (listLimits) thay cho creatorLimit
    const { mine, others } = listLimits({ ...base, assignments: s.assignments }, { createdAt: !!opts.createdAt, docDate: !!opts.docDate });
    if (!mine && !others) continue;
    const open = (x: ListSide) => !!x && x.docMaxAgeDays === null;
    // A seat that sees every row of the tenant needs no filter: the list stays as before (and a background export can run).
    // [2026-12-31 05:44 PM Johnny Chu - Chu Hoàng Anh] OB-L4 ORG-UNITS #1350 — tách wholeTenant ra ngoài: trả nợ lean-code của hàm này
    if (open(mine) && open(others) && wholeTenant(scope)) { checked.add(ctx.data.tx); return null; }
    const dated = (x: NonNullable<ListSide>) => (x.docMaxAgeDays === null || !opts.docDate ? null : sql<boolean>`${sql.ref(opts.docDate)} >= ${localDayBefore(ws.now, x.docMaxAgeDays)}::date`);
    const sideSql = (x: ListSide, who: RawBuilder<boolean>): RawBuilder<boolean> | null => { if (!x) return null; const d = dated(x); return d ? sql<boolean>`(${who} AND ${d})` : who; };
    const both = mine && others && mine.docMaxAgeDays === others.docMaxAgeDays ? sideSql(mine, sql<boolean>`true`) : null;
    const who = both ?? sql<boolean>`(${sql.join([sideSql(mine, sql<boolean>`${col} = ${me}`), sideSql(others, sql<boolean>`${col} IS DISTINCT FROM ${me}`)].filter((x): x is RawBuilder<boolean> => !!x), sql` OR `)})`;
    parts.push(sql<boolean>`(${seatWhere(scope, opts.place ?? {}, units)} AND ${who})`);
  }
  checked.add(ctx.data.tx);
  return parts.length ? sql<boolean>`(${sql.join(parts, sql` OR `)})` : sql<boolean>`false`;
}
