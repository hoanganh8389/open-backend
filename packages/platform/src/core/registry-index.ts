// @bizcity-layer P platform
// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-12 01:22 AM Johnny Chu - Chu Hoàng Anh] META-2 (bizcity-platform LCL-META) — TSDoc tiếng Anh cho API công khai còn thiếu mô tả + thẻ @bizcity-role; chỉ chú thích, không đổi hành vi (K0)
// [2026-12-05 08:05 PM Johnny Chu - Chu Hoàng Anh] UAR-02b (ADR-0012 D8, docs/uar/20 §6) — Framework Registry = FACADE CHỈ ĐỌC trên các registry sẵn có:
//   một mô tả chung (RegistryDescriptor), snapshot JSON canonical + digest (vào artifact / lockfile, so diff giữa hai bản), kiểm namespace theo module,
//   action `core.meta.registry`. KHÔNG bảng CSDL, KHÔNG registry thứ hai — nguồn sự thật vẫn là từng registry chuyên biệt (adapter đọc bên dưới).
//   Không nhét hàm, SQL, bí mật, PII vào mô tả: chỉ khoá, chủ, quyền, phạm vi, phụ thuộc.
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { listEntities } from '../entity/entity.js';
import { listScreens } from '../entity/screen.js';
import { listCaches } from '../cache/cache.js';
import { diagnosticOverrides, listDiagnostics } from '../system/diagnostics.js';
import { listActions, defineAction, servingActions, servingServer, type AnyActionDef } from './actions.js';
import type { FastifyInstance } from 'fastify';
import { listModulePermissions } from './auth.js';
import { listAxes } from './axes.js';
import { listDocumentTypes } from './document-spine.js';
import { listSubscribers } from './events.js';
import { listHooks } from './hooks.js';
import { listItemTypes } from './item-types.js';
import { listItemStepEventTypes } from './item-events.js';
import { listJobDefs } from './jobs.js';
import { registeredModules } from './module-lifecycle.js';
import { unloadedModules } from './module-registry.js';
import { listPorts, portOverrides } from './ports.js';
import { listRoles } from './roles.js';
import { unguardedRoutes } from './route-guards.js';
import { settingsRegistry } from './settings.js';
import { BUILD_VERSION } from './version.js';

/**
 * Ordered list of registry kinds described by the registry facade (module, action, entity, screen, permission, role, document, hook, port, …).
 * @bizcity-role CTR TRS
 */
export const REGISTRY_KINDS = ['module', 'action', 'entity', 'screen', 'permission', 'role', 'document', 'hook', 'subscriber', 'job', 'settings', 'port', 'axis', 'cache', 'diagnostic', 'item-type', 'item-event'] as const;
/**
 * One of the `REGISTRY_KINDS`.
 * @bizcity-role CTR TRS
 */
export type RegistryKind = (typeof REGISTRY_KINDS)[number];

/**
 * Uniform description of one registry entry: kind, key, owner module, version, visibility, dependencies and required permissions.
 * @bizcity-role CTR TRS
 */
export interface RegistryDescriptor {
  kind: RegistryKind;
  /** Khoá trong registry chuyên biệt (mã action, tên thực thể, khoá cài đặt…). */
  key: string;
  /** Module chủ: tiền tố trước dấu chấm đầu (STD-ACT-6) — `core` cho của lõi. */
  ownerModule: string;
  /** Phiên bản module chủ nếu là module đã đăng ký vòng đời, không thì phiên bản lõi. */
  version: string;
  /** public = lộ ra ngoài tiến trình (HTTP / MCP / màn); internal = chỉ trong tiến trình. */
  visibility: 'public' | 'internal';
  dependencies: string[];
  requiredPermissions: string[];
  /** tenant = theo bật / tắt module ở đơn vị; application = cả bản cài. */
  lifecycleScope: 'application' | 'tenant';
}

const ownerOf = (key: string): string => key.split('.')[0] ?? key;
// [2026-12-31 03:24 AM Johnny Chu - Chu Hoàng Anh] OB-L1 L-316 registry-per-server — the action part of the index belongs to one server: `actions` given (createServer passes the actions mounted on its app), else the
//   actions of the server running the current request (core.meta.registry), else every registered action (boot / CLI / one server per process).
/**
 * Scope of a registry read: which kinds, and which server's actions (`actions`; default: the serving server's, else all registered).
 * @bizcity-role TRS
 */
export interface RegistryScope { kinds?: readonly RegistryKind[]; actions?: readonly AnyActionDef[]; /** The server whose modules count (default: the serving one). */ server?: FastifyInstance }
const actionsIn = (opts: Pick<RegistryScope, 'actions'>): readonly AnyActionDef[] => opts.actions ?? servingActions() ?? listActions();

// [2026-12-31 03:39 AM Johnny Chu - Chu Hoàng Anh] OB-L1 L-318 registry-per-server — the module registries (module, entity, screen, permission, role, hook, job, port …) are one per process. createServer records which modules
//   it loaded and which it planned but did not load; an entry owned by a module that ANOTHER live server loaded and this one did not is not this server's.
//   Entries of modules no server recorded (registered outside createServer) stay, as before. One server per process ⇒ nothing is foreign ⇒ same digest.
// [2026-12-31 03:41 AM Johnny Chu - Chu Hoàng Anh] OB-L1 L-318 registry-per-server (a) — plus the modules INSTALLED in this database (module_registry): one installed but not loaded by this server is not this server's,
//   whatever the start order of other servers (a lock must not depend on it), and even with one server (its imported code is not running).
const SERVER_MODULES = new WeakMap<object, { loaded: ReadonlySet<string>; unloaded: ReadonlySet<string>; installed: ReadonlySet<string> }>();
const loadedBy = new Map<string, Set<object>>();
/**
 * Record the modules a server loaded, the planned ones it did not load, and the ones installed in its database (createServer calls it); the registry index and the lock digest of that server use it.
 * @bizcity-role RNT TRS
 */
export function recordServerModules(app: FastifyInstance, loaded: readonly string[], unloaded: readonly string[], installed: readonly string[] = []): void {
  releaseServerModules(app);
  SERVER_MODULES.set(app.server, { loaded: new Set(loaded), unloaded: new Set(unloaded), installed: new Set(installed) });
  for (const k of loaded) { let s = loadedBy.get(k); if (!s) loadedBy.set(k, (s = new Set())); s.add(app.server); }
}
/**
 * Forget the module record of a closed server (createServer calls it on close).
 * @bizcity-role RNT TRS
 */
export function releaseServerModules(app: FastifyInstance): void {
  const rec = SERVER_MODULES.get(app.server);
  if (!rec) return;
  for (const k of rec.loaded) { const s = loadedBy.get(k); s?.delete(app.server); if (s && !s.size) loadedBy.delete(k); }
  SERVER_MODULES.delete(app.server);
}
/** Modules to leave out for one server: its own planned-but-unloaded ones, installed ones it did not load, and those only other servers loaded. Without a record: the process-wide unloaded set. */
const moduleScope = (opts: Pick<RegistryScope, 'server'>): { skip: (owner: string) => boolean } => {
  const srv = opts.server?.server ?? servingServer();
  const rec = srv ? SERVER_MODULES.get(srv) : undefined;
  if (!rec) { const un = unloadedModules(); return { skip: (o) => un.has(o) }; }
  return { skip: (o) => rec.unloaded.has(o) || (!rec.loaded.has(o) && (rec.installed.has(o) || (loadedBy.get(o)?.size ?? 0) > 0)) };
};
const sortStr = (a: string[]): string[] => [...new Set(a)].sort();

/**
 * Mô tả mọi mục của các registry đang nạp trong tiến trình (thứ tự ổn định: kind theo REGISTRY_KINDS, rồi key).
 * @bizcity-role TRS
 */
export function describeRegistry(opts: RegistryScope = {}): RegistryDescriptor[] {
  const scope = moduleScope(opts); // [2026-12-31 03:39 AM Johnny Chu - Chu Hoàng Anh] OB-L1 L-318 registry-per-server
  const mods = new Map(registeredModules().filter((m) => !scope.skip(m.manifest.key)).map((m) => [m.manifest.key, m]));
  const core = BUILD_VERSION.kernel;
  const d = (kind: RegistryKind, key: string, extra: Partial<RegistryDescriptor> = {}): RegistryDescriptor => {
    const owner = extra.ownerModule ?? ownerOf(key);
    const m = mods.get(owner);
    return {
      kind, key, ownerModule: owner, version: m?.manifest.version ?? core, visibility: 'internal',
      dependencies: [], requiredPermissions: [], lifecycleScope: m ? 'tenant' : 'application', ...extra,
    };
  };
  const want = new Set<RegistryKind>(opts.kinds ?? REGISTRY_KINDS);
  const out: RegistryDescriptor[] = [];
  const add = (kind: RegistryKind, f: () => RegistryDescriptor[]) => { if (want.has(kind)) out.push(...f()); };

  add('module', () => [...mods.values()].map((m) => d('module', m.manifest.key, {
    ownerModule: m.manifest.key, dependencies: sortStr(Object.keys(m.requires?.modules ?? {})), lifecycleScope: 'tenant',
  })));
  add('action', () => actionsIn(opts).map((a) => d('action', a.id, {
    visibility: a.expose?.http || a.expose?.mcp ? 'public' : 'internal',
    requiredPermissions: a.permission === 'public' ? [] : [String(a.permission)],
  })));
  add('entity', () => listEntities().map((e) => d('entity', e.key, { visibility: 'public' })));
  add('screen', () => listScreens().map((s) => d('screen', s.key, { visibility: 'public' })));
  add('permission', () => listModulePermissions().map((p) => d('permission', p.key, { ownerModule: p.module })));
  add('role', () => listRoles().map((r) => d('role', String(r.key), { ownerModule: r.app })));
  add('document', () => listDocumentTypes().map((t) => d('document', t.type)));
  add('hook', () => listHooks().map((h) => d('hook', h.id, { ownerModule: h.module })));
  add('subscriber', () => listSubscribers().map((s) => d('subscriber', s.id, { ownerModule: s.module })));
  add('job', () => listJobDefs().map((j) => d('job', j.id, { ownerModule: j.module })));
  add('settings', () => [...settingsRegistry().keys()].map((k) => d('settings', k)));
  add('port', () => listPorts().map((p) => d('port', p)));
  add('axis', () => listAxes().map((x) => d('axis', x.axis, { ownerModule: 'core' })));
  add('cache', () => listCaches().map((x) => d('cache', x.name)));
  add('diagnostic', () => listDiagnostics().map((x) => d('diagnostic', x.code, { ownerModule: 'core' })));

  // [2026-12-06 11:02 AM Johnny Chu - Chu Hoàng Anh] UIF-OS-7 (chủ giao 2026-12-06) — loại vật phẩm + loại sự kiện bước vào facade (UIF-R… ; doc 32 §12 "chạm lane R"). Chỉ khoá / chủ / phiên bản — không trường, không năng lực.
  add('item-type', () => listItemTypes().map((t) => d('item-type', t.def.key, { visibility: 'public' })));
  add('item-event', () => listItemStepEventTypes().map((e) => d('item-event', e, { ownerModule: e.slice(0, e.indexOf('.')), visibility: 'public' })));

  const rank = new Map(REGISTRY_KINDS.map((k, i) => [k, i]));
  // [2026-12-07 12:50 AM Johnny Chu - Chu Hoàng Anh] UAR-AT-09 L-179 — snapshot mô tả cái ĐANG CHẠY: mục của module có mã nhưng Runner không nạp (thực thể / màn / nguồn khai lúc import) bị bỏ.
  //   Trước đây snapshot nêu thực thể + màn của module chưa cài mà không có module / action của nó ⇒ digest phụ thuộc thứ được import, không phải thứ được gắn.
  return out.filter((x) => x.key && !scope.skip(x.ownerModule)).sort((a, b) => (rank.get(a.kind)! - rank.get(b.kind)!) || a.key.localeCompare(b.key));
}

/**
 * JSON canonical (khoá đối tượng sắp xếp) — cùng registry ⇒ cùng chuỗi ⇒ cùng digest.
 * @bizcity-role FND
 */
export function canonicalJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonicalJson).join(',')}]`;
  if (v && typeof v === 'object') return `{${Object.keys(v as object).sort().map((k) => `${JSON.stringify(k)}:${canonicalJson((v as Record<string, unknown>)[k])}`).join(',')}}`;
  return JSON.stringify(v);
}

/**
 * Snapshot `bizcity_registry_snapshot@1` of the loaded registries: canonical SHA-256 digest, counts per kind and all descriptors.
 * @bizcity-role CTR TRS
 */
export interface RegistrySnapshot { schema: 'bizcity_registry_snapshot@1'; digest: string; counts: Record<string, number>; items: RegistryDescriptor[] }

/**
 * Ảnh chụp registry: đưa vào artifact / lockfile (`registry` = digest), so hai bản bằng diffRegistry.
 * @bizcity-role TRS
 */
export function registrySnapshot(opts: RegistryScope = {}): RegistrySnapshot {
  const items = describeRegistry(opts);
  const counts: Record<string, number> = {};
  for (const i of items) counts[i.kind] = (counts[i.kind] ?? 0) + 1;
  return { schema: 'bizcity_registry_snapshot@1', digest: `sha256:${createHash('sha256').update(canonicalJson(items)).digest('hex')}`, counts, items };
}

/**
 * Khác nhau giữa hai ảnh chụp: thêm / bớt / đổi (theo kind + key).
 * @bizcity-role TRS
 */
export function diffRegistry(a: RegistrySnapshot, b: RegistrySnapshot): { added: string[]; removed: string[]; changed: string[] } {
  const idx = (s: RegistrySnapshot) => new Map(s.items.map((i) => [`${i.kind}:${i.key}`, canonicalJson(i)]));
  const A = idx(a), B = idx(b);
  return {
    added: [...B.keys()].filter((k) => !A.has(k)).sort(),
    removed: [...A.keys()].filter((k) => !B.has(k)).sort(),
    changed: [...B.keys()].filter((k) => A.has(k) && A.get(k) !== B.get(k)).sort(),
  };
}

/**
 * Kiểm namespace (UAR-AT-08 phần lõi làm được không cần sửa từng registry): action / hook mang tiền tố của một module ĐÃ ĐĂNG KÝ nhưng không
 * nằm trong khai báo của module đó ⇒ có người đăng ký hộ vào namespace của module khác (khi module tắt, cổng sẽ chặn nhầm / không chặn đúng).
 * Trả danh sách phát hiện (rỗng = sạch); Runner quyết định chặn hay cảnh báo.
 * @bizcity-role TRS GRD
 */
export function checkRegistry(opts: Pick<RegistryScope, 'actions' | 'server'> = {}): string[] {
  const out: string[] = [];
  const acts = actionsIn(opts); // [2026-12-31 03:24 AM Johnny Chu - Chu Hoàng Anh] OB-L1 L-316 registry-per-server
  const scope = moduleScope(opts); // [2026-12-31 03:39 AM Johnny Chu - Chu Hoàng Anh] OB-L1 L-318 registry-per-server — findings about the modules of this server only
  const mods = new Map(registeredModules().filter((m) => !scope.skip(m.manifest.key)).map((m) => [m.manifest.key, m as { actions?: readonly { id: string }[] }]));
  for (const a of acts) {
    const m = mods.get(ownerOf(a.id));
    if (m && m.actions && !m.actions.some((x) => x.id === a.id)) out.push(`UAR_REGISTRY_FOREIGN action ${a.id}: prefix of module "${ownerOf(a.id)}" but not declared by it`);
  }
  for (const [key, m] of mods) for (const x of m.actions ?? []) {
    if (!acts.some((a) => a.id === x.id)) out.push(`UAR_REGISTRY_UNMOUNTED action ${x.id}: declared by module "${key}" but not registered`);
  }
  // [2026-12-06 08:10 PM Johnny Chu - Chu Hoàng Anh] UAR-AT-08 L-176 — hai registry còn THAY (không ném) khi trùng khoá: cổng (providePort) và phép kiểm (registerDiagnostics).
  //   Thay mà không khai lý do (replaces) ⇒ UAR_REGISTRY_COLLISION. Các registry khác ném ngay lúc đăng ký (khác đối tượng cùng khoá).
  for (const o of portOverrides()) if (!o.reason) out.push(`UAR_REGISTRY_COLLISION port ${o.port}: provided again by a different provider without { replaces }`);
  for (const o of diagnosticOverrides()) if (!o.reason) out.push(`UAR_REGISTRY_COLLISION diagnostic ${o.code}: "${o.title}" replaced "${o.replacedTitle}" without replaces`);
  // [2026-12-29 10:36 PM Johnny Chu - Chu Hoàng Anh] AUTHZ-A5 — route tự mở và màn chưa khai quyền đọc
  for (const x of unguardedRoutes()) out.push(`UAR_ROUTE_UNGUARDED ${x.method} ${x.url}${x.at ? ` at ${x.at}` : ''}: any signed-in caller can use it — add preHandler: requirePermission('<module>:<verb>'), turn it into an action, or wrap its own check in routeGuard()`);
  for (const s of listScreens()) if (!scope.skip(s.key.split('.')[0]!) && !(s.kind === 'document' ? s.permission : s.entity.permissions.read)) out.push(`UAR_SCREEN_UNGUARDED ${s.key}: no read permission — declare one on the ${s.kind === 'document' ? 'screen' : 'entity'}`);
  return [...new Set(out)].sort();
}

const Desc = z.object({
  kind: z.enum(REGISTRY_KINDS), key: z.string(), ownerModule: z.string(), version: z.string(), visibility: z.enum(['public', 'internal']),
  dependencies: z.array(z.string()), requiredPermissions: z.array(z.string()), lifecycleScope: z.enum(['application', 'tenant']),
});

/**
 * `core.meta.registry` — GET /api/v1/meta/registry. Quyền devtools:read (D019-3: chủ đơn vị + vai developer; không khoá API, không AI) — mô tả không có bí mật
 * nhưng lộ hình dạng hệ thống. Lọc theo kind bằng `?kinds=action,entity`.
 * @bizcity-role TRS
 */
export const registryMetaAction = defineAction({
  id: 'core.meta.registry', title: 'Sổ năng lực (registry)', permission: 'devtools:read', effect: 'read', idempotency: 'natural',
  input: z.object({ kinds: z.string().regex(/^[a-z,]*$/).optional() }),
  output: z.object({ schema: z.literal('bizcity_registry_snapshot@1'), digest: z.string(), counts: z.record(z.string(), z.number()), items: z.array(Desc), findings: z.array(z.string()) }),
  expose: { http: { method: 'GET', path: '/api/v1/meta/registry' }, mcp: false, ai: 'deny' },
  async handler(_ctx, { kinds }) {
    const want = kinds ? kinds.split(',').filter((k): k is RegistryKind => (REGISTRY_KINDS as readonly string[]).includes(k)) : undefined;
    return { ...registrySnapshot({ kinds: want }), findings: checkRegistry() };
  },
});
