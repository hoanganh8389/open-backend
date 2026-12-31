// @bizcity-layer P actions
// [2026-12-28 05:00 PM Johnny Chu - Chu Hoàng Anh] OB-L2-OB06 — tài liệu OpenAPI 3.1 sinh từ action đã đăng ký (OB06-R2), lọc theo quyền người gọi
/**
 * OPENAPI (OB06-R2) — một tài liệu OpenAPI 3.1 SINH TỪ REGISTRY ACTION, không viết tay.
 *
 *   buildOpenApi(defs, o)   hàm thuần, tất định: cùng registry + cùng người xem ⇒ cùng tài liệu (đường dẫn, phương thức, mã lỗi sắp xếp)
 *   core.meta.openapi       GET /api/v1/meta/openapi — phong bì chuẩn { ok, data: <tài liệu>, meta }
 *   GET /api/v1/openapi.json  cùng tài liệu, KHÔNG phong bì, cho công cụ (Swagger UI, sinh SDK); cùng luật xem
 *
 * Ai thấy gì (giống tools/list của MCP, STD-MCP-7): chỉ action có `expose.http` mà người gọi CHẠY ĐƯỢC (module của action đang bật ở đơn vị và đã nạp):
 *   permission 'public' ⇒ mọi người; SIGNED_IN ⇒ người dùng đã đăng nhập (không phải khoá API / trợ lý); còn lại ⇒ người gọi có quyền đó.
 *   Khách chưa đăng nhập chỉ thấy action công khai — không lộ tên, đường dẫn hay khuôn dữ liệu của action cần quyền.
 *
 * Khuôn dữ liệu: zod → JSON Schema draft 2020-12 bằng `z.toJSONSchema` của zod 4 (cùng cách MCP sinh inputSchema; không thêm phụ thuộc).
 * Đầu vào tách như mountActions: tham số đường dẫn → `in: path`; GET/DELETE: phần còn lại → `in: query`; POST/PUT/PATCH: phần còn lại
 * → requestBody, `expose.http.query` → `in: query`. Kiểu không biểu diễn được (z.custom, transform, vòng lặp) ⇒ `{}` (mọi giá trị).
 * App gắn: mountOpenApi(app) — lõi không tự mở đường.
 */
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { ERROR_CATALOG } from '@bizcity/contracts';
import { AsyncLocalStorage } from 'node:async_hooks';
import { actionsOf, defineAction, listActions, mountActions, runAction, SIGNED_IN, type AnyActionDef } from './actions.js';
// [2026-12-31 02:46 AM Johnny Chu - Chu Hoàng Anh] OB-L1 L-315 registry-per-server (L-314 đã dùng cho OB-L3) — the document lists the actions of the app that serves it (set per request by mountOpenApi); outside such a request, every registered action
const docScope = new AsyncLocalStorage<() => AnyActionDef[]>();
import { readAbout } from './about.js';
import { disabledGatedModules } from './module-registry.js';
import type { Permission } from './auth.js';

type Json = Record<string, unknown>;

/**
 * Viewer of the generated document: which permissions the caller holds and whether it is a signed-in person.
 * @bizcity-role CTR GRD
 */
export interface OpenApiViewer {
  /** Người gọi có quyền `p` (ctx.can). */
  can(p: Permission): boolean;
  /** Người dùng đã đăng nhập (không phải khách, khoá API hay trợ lý) — điều kiện của SIGNED_IN. */
  signedIn: boolean;
  // [2026-12-28 05:13 PM Johnny Chu - Chu Hoàng Anh] OB-L2-OB06 — ẩn action của module đã tắt / không nạp (như MCP, route: MODULE_DISABLED)
  /** Khoá module đang tắt ở đơn vị hoặc không nạp (disabledGatedModules): action `<khoá>.…` không vào tài liệu. */
  offModules?: ReadonlySet<string>;
}

/**
 * Options of `buildOpenApi`: viewer plus `info.title` / `info.version` of the document.
 * @bizcity-role CTR
 */
export interface OpenApiOptions extends OpenApiViewer {
  title?: string;
  version?: string;
}

/**
 * Whether `viewer` may see (= may call) action `def` in the document.
 * @bizcity-role GRD
 */
export function openApiVisible(def: AnyActionDef, viewer: OpenApiViewer): boolean {
  // [2026-12-28 05:13 PM Johnny Chu - Chu Hoàng Anh] OB-L2-OB06 — ẩn action của module đã tắt / không nạp (như MCP, route: MODULE_DISABLED)
  if (viewer.offModules?.has(def.id.split('.')[0]!)) return false;
  if (def.permission === 'public') return true;
  if (def.permission === SIGNED_IN) return viewer.signedIn;
  return viewer.can(def.permission);
}

function schemaOf(s: z.ZodType, io: 'input' | 'output'): Json {
  try {
    const { $schema: _bo, ...j } = z.toJSONSchema(s, { target: 'draft-2020-12', io, unrepresentable: 'any', cycles: 'throw' }) as Json;
    return j;
  } catch {
    return {}; // nuot-loi: khuôn không đổi được sang JSON Schema (vòng lặp…) ⇒ mọi giá trị; tài liệu vẫn sinh đủ
  }
}

const pathParams = (path: string) => [...path.matchAll(/:([A-Za-z_][A-Za-z0-9_]*)/g)].map((m) => m[1]!);
const oaPath = (path: string) => path.replace(/:([A-Za-z_][A-Za-z0-9_]*)/g, '{$1}');
const mask = (names: string[]) => Object.fromEntries(names.map((n) => [n, true])) as Record<string, true>;

/** Mỗi thuộc tính của một khuôn object ⇒ một tham số `in`. */
function paramsOf(obj: z.ZodObject, where: 'path' | 'query'): Json[] {
  const j = schemaOf(obj, 'input');
  const props = (j.properties ?? {}) as Record<string, Json>;
  const req = new Set((j.required ?? []) as string[]);
  return Object.keys(props).sort().map((name) => {
    const { description, ...schema } = props[name]!;
    return { name, in: where, required: where === 'path' || req.has(name), ...(typeof description === 'string' ? { description } : {}), schema };
  });
}

const ERROR_SCHEMA: Json = {
  type: 'object', required: ['ok', 'error'],
  properties: {
    ok: { const: false },
    error: {
      type: 'object', required: ['code', 'message', 'requestId'],
      properties: {
        code: { type: 'string', enum: Object.keys(ERROR_CATALOG).sort() },
        message: { type: 'string' }, requestId: { type: 'string' }, traceId: { type: 'string' }, details: {},
        fields: { type: 'array', items: { type: 'object', properties: { path: { type: 'string' }, message: { type: 'string' } } } },
      },
    },
  },
};

function operation(def: AnyActionDef): Json {
  const http = def.expose.http!;
  const names = pathParams(http.path);
  const inQuery = http.method === 'GET' || http.method === 'DELETE';
  const qNames = !inQuery && http.query ? Object.keys(http.query.shape) : [];
  const input = def.input as z.ZodObject;
  const rest = input.omit({ ...mask(names), ...mask(qNames) } as never) as z.ZodObject;
  const parameters: Json[] = [];
  if (names.length) parameters.push(...paramsOf(input.pick(mask(names) as never) as z.ZodObject, 'path'));
  if (inQuery) parameters.push(...paramsOf(rest, 'query'));
  else if (http.query) parameters.push(...paramsOf(http.query, 'query'));
  if (def.dryRun) parameters.push({ name: 'dryRun', in: 'query', required: false, description: '1 = chạy thử trong giao dịch rồi huỷ, không ghi gì', schema: { type: 'string', enum: ['0', '1', 'true', 'false'] } });
  if (def.effect === 'write' && !def.publicWrite && def.idempotency !== 'none') {
    parameters.push({ name: 'Idempotency-Key', in: 'header', required: def.idempotency === 'required', description: 'Một khoá cho một ý định thao tác (8–128 ký tự); gửi lại cùng khoá + cùng nội dung ⇒ trả đúng phản hồi lần đầu', schema: { type: 'string', minLength: 8, maxLength: 128 } });
  }
  const hasBody = !inQuery && Object.keys(rest.shape).length > 0;
  const status = String(http.status ?? 200);
  const success = {
    type: 'object', required: ['ok', 'data'],
    properties: { ok: { const: true }, data: schemaOf(def.output as z.ZodType, 'output'), meta: { type: 'object', additionalProperties: true } },
  };
  return {
    operationId: def.id,
    summary: def.title,
    ...(def.description ? { description: def.description } : {}),
    ...(def.tags?.length ? { tags: [...def.tags] } : {}),
    ...(parameters.length ? { parameters } : {}),
    ...(hasBody ? { requestBody: { required: !rest.safeParse({}).success, content: { 'application/json': { schema: schemaOf(rest, 'input') } } } } : {}),
    responses: {
      [status]: { description: 'Thành công', content: { 'application/json': { schema: success } } },
      default: { description: 'Lỗi (bizcity_errors@1)', content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } },
    },
    security: def.permission === 'public' ? [] : [{ bearerAuth: [] }, { apiKey: [] }],
    'x-bizcity-action': { id: def.id, permission: def.permission, effect: def.effect, idempotency: def.idempotency },
  };
}

/**
 * Build the OpenAPI 3.1 document of the HTTP actions in `defs` that `o` may call. Pure and deterministic (paths, methods and tags sorted).
 * @bizcity-role CTR RNT
 */
export function buildOpenApi(defs: readonly AnyActionDef[], o: OpenApiOptions): Json {
  const paths: Record<string, Record<string, Json>> = {};
  const tags = new Set<string>();
  const seen = [...defs].filter((d) => d.expose.http && openApiVisible(d, o))
    .sort((a, b) => a.expose.http!.path.localeCompare(b.expose.http!.path) || a.expose.http!.method.localeCompare(b.expose.http!.method) || a.id.localeCompare(b.id));
  for (const def of seen) {
    const p = oaPath(def.expose.http!.path);
    const m = def.expose.http!.method.toLowerCase();
    (paths[p] ??= {})[m] ??= operation(def); // trùng đường dẫn + phương thức: lần gắn route thứ hai bị Fastify từ chối, giữ action đầu theo thứ tự mã
    for (const t of def.tags ?? []) tags.add(t);
  }
  return {
    openapi: '3.1.0',
    info: { title: o.title ?? 'Open Backend API', version: o.version ?? '0.0.0' },
    ...(tags.size ? { tags: [...tags].sort().map((name) => ({ name })) } : {}),
    paths,
    components: {
      schemas: { Error: ERROR_SCHEMA },
      securitySchemes: {
        bearerAuth: { type: 'http', scheme: 'bearer', description: 'Phiên đăng nhập hoặc khoá API: Authorization: Bearer <token>' },
        apiKey: { type: 'apiKey', in: 'header', name: 'x-api-key', description: 'Khoá API' },
      },
    },
  };
}

const DOC = z.record(z.string(), z.unknown());

/**
 * `core.meta.openapi` — GET /api/v1/meta/openapi: OpenAPI 3.1 of the actions the caller may call (guest ⇒ public actions only).
 * @bizcity-role CTR TRS
 */
export const openApiMetaAction = defineAction({
  id: 'core.meta.openapi', title: 'Tài liệu OpenAPI', permission: 'public', effect: 'read', idempotency: 'natural',
  description: 'OpenAPI 3.1 sinh từ action đã đăng ký; chỉ gồm action người gọi chạy được.',
  input: z.object({}), output: DOC,
  expose: { http: { method: 'GET', path: '/api/v1/meta/openapi' } },
  async handler(ctx) {
    const signedIn = ctx.actor.id !== 'public' && ctx.actor.kind === 'user';
    // [2026-12-28 05:13 PM Johnny Chu - Chu Hoàng Anh] OB-L2-OB06 — ẩn action của module đã tắt / không nạp (như MCP, route: MODULE_DISABLED)
    const offModules = await disabledGatedModules(ctx.tenant.id || undefined, ctx.data.tx);
    return buildOpenApi((docScope.getStore() ?? listActions)(), { can: (p) => ctx.can(p), signedIn, offModules, version: readAbout().openSilk.version });
  },
});

/**
 * Mount `core.meta.openapi` and the raw `GET /api/v1/openapi.json` (same document, no envelope, same visibility rules).
 * @bizcity-role RNT
 */
export function mountOpenApi(app: FastifyInstance): void {
  mountActions(app, [openApiMetaAction as AnyActionDef]);
  // [2026-12-31 02:46 AM Johnny Chu - Chu Hoàng Anh] OB-L1 L-315 registry-per-server (L-314 đã dùng cho OB-L3)
  const pool = () => actionsOf(app);
  app.addHook('onRequest', (_req, _reply, done) => { docScope.run(pool, done); });
  app.get('/api/v1/openapi.json', { config: { public: true } }, async (req, reply) => {
    const res = await runAction(openApiMetaAction as AnyActionDef, {}, { auth: req.auth, requestId: String(req.id) });
    return reply.header('cache-control', 'no-store').send(res.data);
  });
}
