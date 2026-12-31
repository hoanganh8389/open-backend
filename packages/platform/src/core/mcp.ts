// @bizcity-layer P mcp
// [2026-12-12 01:22 AM Johnny Chu - Chu Hoàng Anh] META-2 (bizcity-platform LCL-META) — TSDoc tiếng Anh cho API công khai còn thiếu mô tả + thẻ @bizcity-role; chỉ chú thích, không đổi hành vi (K0)
// [2026-12-08 08:05 PM Johnny Chu - Chu Hoàng Anh] S046-13 — lượt B app mỏng: cửa MCP rút từ open-ketoan (modules/system/mcp.routes.ts + core/json-schema.ts), cùng hành vi
/**
 * MCP (bizcity_mcp@1 — hồ sơ của bizcity-mcp-tool@1.0.0).
 *   POST /mcp   JSON-RPC 2.0, một đối tượng, không giữ phiên: initialize, ping, tools/list, tools/call
 *
 * Công cụ SINH TỪ REGISTRY ACTION, không viết tay: action có `expose.mcp` và `expose.ai` ∈ read | propose.
 *   - tên = id action, `-` → `_` (STD-MCP-1); annotations / confirm suy từ expose.ai (STD-MCP-3);
 *   - chỉ liệt kê công cụ người gọi có quyền (STD-MCP-7); danh sách có trần (STD-MCP-8);
 *   - ghi (propose): XÁC NHẬN TRƯỚC (STD-MCP-4). Không kèm confirm_token → chạy thử để xem trước, cấp token (mcp_confirm_tokens, một lần,
 *     900 giây, gắn công cụ + người gọi + băm tham số). Có token → ghi thật với Idempotency-Key = mcp:<token> (STD-MCP-5), bằng chứng via = mcp:<client>.
 * [2026-12-28 07:54 PM Johnny Chu - Chu Hoàng Anh] OB-L3 — OB14-R2 XÁC NHẬN BỞI NGƯỜI: tác tử không tự xác nhận token của mình. Gọi lại kèm confirm_token chỉ ghi khi một NGƯỜI đã duyệt:
 *     POST /api/v1/mcp/approve { confirmToken, tool, arguments }   (mountMcpRoutes gắn cùng /mcp)
 *   - người duyệt phải là phiên đăng nhập của người dùng (vé Bearer có phiên — sessionId), không phải khoá API / app ⇒ 403;
 *   - không phải chính phiên đã gọi MCP (token mang dấu băm của phiên / khoá gọi; trùng ⇒ 403 MCP_CONFIRM_SELF);
 *   - người gọi là người dùng ⇒ chỉ chính người đó (phiên khác, ví dụ trình duyệt) duyệt được; người gọi là khoá API / app ⇒ người dùng của đơn vị
 *     có quyền của action; mọi trường hợp người duyệt phải có quyền của action;
 *   - gắn đúng việc đang chờ: cùng đơn vị, cùng công cụ, băm tham số người duyệt gửi = băm lúc xem trước (khác ⇒ MCP_CONFIRM_ARGS_CHANGED);
 *   - một lần (dòng duyệt `approval:<jti>` trong mcp_confirm_tokens, khoá chính ⇒ duyệt lần hai 409), hết hạn cùng token (900 giây).
 *   Chưa duyệt ⇒ tools/call trả `status: awaiting_approval` (complete:false, không phải lỗi) để tác tử chờ / nhắc người dùng.
 *   Không bảng mới: dòng duyệt nằm trong mcp_confirm_tokens (actor = người duyệt).
 * Lõi không gọi LLM ở đây. Phần theo app (lõi không viết chữ nghiệp vụ — R-CORE-8), truyền qua mountMcpRoutes(app, o):
 *   name / title / instructions   serverInfo + lời dẫn cho client (open-ketoan: 'bizcity-core-ketoan', lời dẫn kế toán)
 *   mode.read / mode.write        nhãn _meta.bizcity.mode (open-ketoan: 'accounting' / 'accounting_entry'; mặc định 'read' / 'write')
 *   aliasPrefix                   tiền tố llm_alias (open-ketoan: 'kt_'; mặc định 'bz_')
 * App gắn: mountMcpRoutes(app, o) — lõi không tự mở đường.
 */
import { createHash, randomBytes } from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z, ZodError } from 'zod';
import { ERROR_CATALOG, MCP_ERROR_CATALOG } from '@bizcity/contracts';
import { db } from '../db/client.js';
import { authOf, requireAuthenticated, type AuthContext } from './auth.js';
import { AppError, Errors } from './errors.js';
import { mountedActions, requestHash, runAction, runWithActions, type AnyActionDef } from './actions.js';
import { BUILD_VERSION } from './version.js';
import { metrics } from './metrics.js';
import { markError, withSpan } from './tracing.js';

/**
 * Plain JSON object type (`Record<string, unknown>`) used for MCP payloads and JSON Schemas.
 * @bizcity-role CTR
 */
export type Json = Record<string, unknown>;
/**
 * zod → JSON Schema (draft 2020-12) cho inputSchema / outputSchema của công cụ: phía vào (trường có mặc định không bắt buộc);
 * kiểu không biểu diễn được (z.custom, transform) → {}.
 * @bizcity-role FND INT
 */
export function zodToJson(s: z.ZodType): Json {
  const { $schema: _bo, ...j } = z.toJSONSchema(s, { target: 'draft-2020-12', io: 'input', unrepresentable: 'any' }) as Json;
  return j;
}

/**
 * Options for the MCP endpoint: server name, title, instructions, read/write mode labels and the LLM alias prefix for tools.
 * @bizcity-role CTR INT
 */
export interface McpOptions {
  name?: string;
  title?: string;
  instructions?: string;
  mode?: { read?: string; write?: string };
  aliasPrefix?: string;
}
const MCP_DEFAULTS = {
  name: 'bizcity-core', title: 'Bizcity Core',
  instructions: 'Công cụ của một đơn vị, sinh từ action. Mọi thao tác ghi phải xem trước rồi người dùng xác nhận (confirm_token). data.as_of là thời điểm số liệu.',
  mode: { read: 'read', write: 'write' }, aliasPrefix: 'bz_',
};

const CONFIRM_TTL_MS = 900_000;
// [2026-12-28 07:54 PM Johnny Chu - Chu Hoàng Anh] OB-L3 — OB14-R2: dấu của thông tin xác thực đã gọi MCP (phiên, hoặc khoá / người khi không có phiên) — gắn vào jti để người duyệt không thể là chính phiên đó
const credMark = (auth: AuthContext) => createHash('sha256').update(auth.sessionId ? `ssn:${auth.sessionId}` : `actor:${auth.actor}`).digest('base64url').slice(0, 16);
const APPROVAL = (jti: string) => `approval:${jti}`;
const LIST_LIMIT = 50;
const LIST_MAX = 500;
const PROTOCOL = '2025-06-18';

// ── Công cụ ───────────────────────────────────────────────────────────────────────────────────────────────────────────────
const toolName = (a: AnyActionDef) => a.id.replace(/-/g, '_');
const llmAlias = (a: AnyActionDef, prefix: string) => `${prefix}${a.id.split('.').slice(1).join('_').replace(/[^a-z0-9_]/g, '_')}`.slice(0, 64);
const isTool = (a: AnyActionDef) => !!a.expose.mcp && (a.expose.ai === 'read' || a.expose.ai === 'propose');
const canCall = (a: AnyActionDef, auth: AuthContext) => a.permission === 'public' || auth.permissions.has(a.permission);
// [2026-12-31 02:46 AM Johnny Chu - Chu Hoàng Anh] OB-L1 L-315 registry-per-server (L-314 đã dùng cho OB-L3) — tools come from the actions mounted on THIS app (pool), never from the process-wide registry
type Pool = () => AnyActionDef[];
const visibleTools = (pool: Pool, auth: AuthContext) => pool().filter((a) => isTool(a) && canCall(a, auth));

function descriptor(a: AnyActionDef, o: { mode: { read: string; write: string }; aliasPrefix: string }) {
  const read = a.effect === 'read';
  const out = zodToJson(a.output);
  const dataSchema = out.type === 'object'
    ? { ...out, properties: { ...(out.properties as Json), as_of: { type: 'string', format: 'date-time', description: 'Thời điểm số liệu (UTC)' } } }
    : { type: 'object', properties: { items: out, as_of: { type: 'string', format: 'date-time' } } };
  return {
    name: toolName(a),
    title: a.title,
    description: [a.title, a.description, read ? '' : 'Ghi: lần gọi đầu chỉ trả bản xem trước + confirm_token; người dùng đồng ý thì gọi lại cùng tham số kèm confirm_token.', `Quyền: ${a.permission}.`]
      .filter(Boolean).join(' '),
    inputSchema: zodToJson(a.input),
    outputSchema: { type: 'object', properties: { success: { type: 'boolean' }, complete: { type: 'boolean' }, message: { type: 'string' }, data: dataSchema, meta: { type: 'object' } } },
    annotations: read
      ? { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }
      : { readOnlyHint: false, destructiveHint: !!a.expose.destructive, idempotentHint: true, openWorldHint: false },
    _meta: {
      bizcity: {
        contract: 'bizcity-mcp-tool@1.0.0', profile: 'bizcity_mcp@1', action: a.id,
        mode: read ? o.mode.read : o.mode.write, confirm: read ? 'never' : 'always', llm_alias: llmAlias(a, o.aliasPrefix), since: '1.0',
      },
    },
  };
}

// ── Phong bì kết quả (tool §3) ────────────────────────────────────────────────────────────────────────────────────────────
function toolOk(title: string, data: unknown, meta: Json, opts: { complete?: boolean; message?: string; limit?: number } = {}) {
  const asOf = new Date().toISOString();
  const limit = Math.min(Math.max(opts.limit ?? LIST_LIMIT, 1), LIST_MAX);
  let body: Json;
  if (Array.isArray(data)) {
    body = { items: data.slice(0, limit), as_of: asOf };
    meta = { ...meta, total: data.length, truncated: data.length > limit };
  } else body = { ...((data ?? {}) as Json), as_of: asOf };
  const message = opts.message ?? `${title}: xong`;
  const env = { success: true, complete: opts.complete ?? true, message, data: body, meta };
  return { content: [{ type: 'text', text: `${message}\n${JSON.stringify(body).slice(0, 20_000)}` }], structuredContent: env };
}

// Gợi ý / thử lại lấy từ danh mục mã lỗi (bizcity_errors@1) — một nguồn với API và tài liệu.
const SPEC: Record<string, { hint: string; retryable: boolean }> = { ...ERROR_CATALOG, ...MCP_ERROR_CATALOG };

function toolError(code: string, message: string, details?: unknown) {
  const hint = SPEC[code]?.hint ?? '';
  return {
    isError: true,
    content: [{ type: 'text', text: hint ? `${message} ${hint}` : message }],
    structuredContent: { success: false, code, message, hint, help_code: code, error: { code, retryable: SPEC[code]?.retryable ?? false, details: details ?? null } },
  };
}

function errorOf(err: unknown) {
  if (err instanceof AppError) return toolError(err.code, err.message, err.details);
  if (err instanceof ZodError) return toolError('VALIDATION_ERROR', 'Tham số không hợp lệ', err.issues.map((i) => `${i.path.join('.')}: ${i.message}`));
  return toolError('INTERNAL_ERROR', 'Lỗi hệ thống');
}

// ── tools/call ────────────────────────────────────────────────────────────────────────────────────────────────────────────
interface CallParams { name?: unknown; arguments?: unknown; _meta?: Record<string, unknown> }

async function callTool(pool: Pool, req: FastifyRequest, auth: AuthContext, params: CallParams) {
  const name = String(params.name ?? '');
  // [2026-12-08 08:23 PM Johnny Chu - Chu Hoàng Anh] S046-4 phần 3 — bí danh mã action: tên công cụ cũ (từ ActionDef.aliases) vẫn gọi được; tools/list chỉ liệt kê tên mới
  const def = visibleTools(pool, auth).find((a) => toolName(a) === name || (a.aliases ?? []).some((x) => x.replace(/-/g, '_') === name));
  if (!def) return toolError('NOT_FOUND', `Không có công cụ ${name}, hoặc tài khoản đang dùng không có quyền gọi`);
  const meta = params._meta ?? {};
  const args = { ...((params.arguments ?? {}) as Record<string, unknown>) };
  const confirmToken = (meta.confirm_token ?? args.confirm_token) as string | undefined;
  delete args.confirm_token;
  const via = `mcp:${String(meta.client ?? 'client').replace(/[^\w.-]/g, '').slice(0, 40) || 'client'}`;
  const base = { auth, requestId: String(req.id), via };
  // Span MCP (S2, ADR-0010): chỉ tên công cụ ĐÃ ĐĂNG KÝ (tên lạ trả NOT_FOUND ở trên, không thành tên span), kênh, pha xác nhận.
  const phase = def.effect === 'read' ? 'read' : confirmToken ? 'confirm' : 'preview';
  return withSpan(`mcp tools/call ${name}`, {
    attributes: { 'bizcity.mcp.tool': name, 'bizcity.mcp.via': via, 'bizcity.mcp.phase': phase, 'bizcity.module': def.id.split('.')[0]! },
  }, async (span) => {
  try {
    if (def.effect === 'read') {
      const r = await runAction(def, args, base);
      return toolOk(def.title, r.data, { requestId: r.meta.requestId }, { limit: Number(meta.limit) || undefined });
    }
    const argsHash = requestHash(args);
    if (!confirmToken) {
      // Xem trước = chạy thật trong giao dịch rồi huỷ (bút toán, số chứng từ… đúng như khi ghi); action không hỗ trợ thì xem trước tham số.
      const preview = def.dryRun ? (await runAction(def, args, { ...base, dryRun: true })).data : def.input.parse(args);
      // [2026-12-28 07:54 PM Johnny Chu - Chu Hoàng Anh] OB-L3 — OB14-R2: jti = ngẫu nhiên + "." + dấu phiên gọi
      const jti = `${randomBytes(24).toString('base64url')}.${credMark(auth)}`;
      const expiresAt = new Date(Date.now() + CONFIRM_TTL_MS);
      await db.insertInto('mcp_confirm_tokens').values({ jti, tenant_id: auth.tenantId, tool: name, actor: auth.actor, args_hash: argsHash, expires_at: expiresAt }).execute();
      return toolOk(def.title, { status: 'needs_confirmation', preview, confirm_token: jti, expires_at: expiresAt.toISOString(), approve: { method: 'POST', path: '/api/v1/mcp/approve', by: 'signed-in user session, not this caller' } }, { requestId: String(req.id) },
        { complete: false, message: `Cần người dùng xác nhận trước khi ${def.title.toLowerCase()} — người dùng duyệt ở ứng dụng, rồi gọi lại kèm confirm_token` });
    }
    const tok = await db.selectFrom('mcp_confirm_tokens').selectAll().where('jti', '=', confirmToken).where('tenant_id', '=', auth.tenantId).executeTakeFirst();
    if (!tok || tok.tool !== name || tok.actor !== auth.actor || new Date(tok.expires_at).getTime() < Date.now()) {
      return toolError('MCP_CONFIRM_INVALID', 'Token xác nhận sai, hết hạn hoặc không thuộc công cụ / người gọi này');
    }
    if (tok.args_hash !== argsHash) return toolError('MCP_CONFIRM_ARGS_CHANGED', 'Tham số khác bản đã xem trước');
    const clientKey = meta.idempotency_key == null ? null : String(meta.idempotency_key);
    // Token một lần: gọi lại chỉ được khi kèm đúng idempotency_key của lần dùng đầu (STD-MCP-5) → trả kết quả cũ.
    if (tok.used_at && (clientKey === null || tok.idempotency_key !== clientKey)) return toolError('MCP_CONFIRM_INVALID', 'Token xác nhận đã dùng');
    // [2026-12-28 07:54 PM Johnny Chu - Chu Hoàng Anh] OB-L3 — OB14-R2: chỉ ghi khi một người đã duyệt đúng token + đúng tham số
    const ok = await db.selectFrom('mcp_confirm_tokens').select(['actor', 'args_hash']).where('jti', '=', APPROVAL(confirmToken)).where('tenant_id', '=', auth.tenantId).executeTakeFirst();
    if (!ok || ok.args_hash !== argsHash) {
      return toolOk(def.title, { status: 'awaiting_approval', confirm_token: confirmToken, expires_at: new Date(tok.expires_at).toISOString() }, { requestId: String(req.id) },
        { complete: false, message: 'Người dùng chưa duyệt thao tác này — chờ người dùng duyệt rồi gọi lại' });
    }
    const r = await runAction(def, args, { ...base, idempotencyKey: `mcp:${confirmToken}` });
    await db.updateTable('mcp_confirm_tokens').set({ used_at: new Date(), idempotency_key: clientKey })
      .where('jti', '=', confirmToken).where('used_at', 'is', null).execute();
    // data.status nói về luồng xác nhận (needs_confirmation → done); kết quả của action nằm riêng ở data.result.
    return toolOk(def.title, { status: 'done', result: r.data }, { requestId: r.meta.requestId, receipt: r.meta.receipt, replayed: r.meta.idempotency === 'replayed' });
  } catch (err) {
    markError(span, err);
    if (!(err instanceof AppError) && !(err instanceof ZodError)) req.log.error({ err, tool: name }, 'mcp tools/call lỗi');
    return errorOf(err);
  }
  });
}

// ── Duyệt bởi người (OB14-R2) ──────────────────────────────────────────────────────────────────────────────────────────────
// [2026-12-28 07:54 PM Johnny Chu - Chu Hoàng Anh] OB-L3 — OB14-R2: người dùng đăng nhập duyệt một việc ghi MCP đang chờ (xem chú thích đầu tệp)
const approveBody = z.object({ confirmToken: z.string().min(10).max(200), tool: z.string().min(1).max(200), arguments: z.record(z.string(), z.unknown()).default({}) });
async function approve(pool: Pool, auth: AuthContext, body: unknown): Promise<{ approved: true; tool: string; expiresAt: string }> {
  if (auth.kind !== 'user' || !auth.sessionId) throw new AppError('FORBIDDEN', 'Chỉ người dùng đăng nhập (phiên) mới duyệt được thao tác của tác tử — khoá API / app không duyệt được', 403, { reason: 'MCP_CONFIRM_NOT_HUMAN' });
  const b = approveBody.parse(body ?? {});
  const tok = await db.selectFrom('mcp_confirm_tokens').selectAll().where('jti', '=', b.confirmToken).where('tenant_id', '=', auth.tenantId).executeTakeFirst();
  if (!tok || b.confirmToken.startsWith('approval:') || new Date(tok.expires_at).getTime() < Date.now() || tok.used_at) throw new AppError('NOT_FOUND', 'Token xác nhận sai, hết hạn hoặc đã dùng', 404, { reason: 'MCP_CONFIRM_INVALID' });
  if (tok.tool !== b.tool) throw new AppError('NOT_FOUND', 'Token không thuộc công cụ này', 404, { reason: 'MCP_CONFIRM_INVALID' });
  if (b.confirmToken.split('.')[1] === credMark(auth)) throw new AppError('FORBIDDEN', 'Phiên đã gọi tác tử không tự duyệt được — duyệt từ một phiên đăng nhập khác của người dùng', 403, { reason: 'MCP_CONFIRM_SELF' });
  if (tok.actor.startsWith('user:') && tok.actor !== auth.actor) throw new AppError('FORBIDDEN', 'Chỉ người đã giao việc cho tác tử mới duyệt được', 403, { reason: 'MCP_CONFIRM_OTHER_USER' });
  const def = pool().find((a) => isTool(a) && toolName(a) === tok.tool);
  if (!def || !canCall(def, auth)) throw new AppError('FORBIDDEN', 'Người duyệt không có quyền của thao tác này', 403, { reason: 'MCP_CONFIRM_NO_PERMISSION' });
  if (requestHash(b.arguments) !== tok.args_hash) throw Errors.conflict('Tham số khác bản đã xem trước', { reason: 'MCP_CONFIRM_ARGS_CHANGED' });
  const ins = await db.insertInto('mcp_confirm_tokens').values({ jti: APPROVAL(b.confirmToken), tenant_id: auth.tenantId, tool: tok.tool, actor: auth.actor, args_hash: tok.args_hash, expires_at: tok.expires_at })
    .onConflict((c) => c.column('jti').doNothing()).returning('jti').executeTakeFirst();
  if (!ins) throw Errors.conflict('Thao tác này đã được duyệt');
  return { approved: true, tool: tok.tool, expiresAt: new Date(tok.expires_at).toISOString() };
}

// ── Endpoint ──────────────────────────────────────────────────────────────────────────────────────────────────────────────
const rpcError = (id: unknown, code: number, message: string) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } });

/**
 * Mount the authenticated `POST /mcp` JSON-RPC endpoint that lists MCP-exposed actions as tools and runs tool calls through the action runtime.
 * @bizcity-role INT RNT
 */
export async function mountMcpRoutes(app: FastifyInstance, opts: McpOptions = {}): Promise<void> {
  const o = { ...MCP_DEFAULTS, ...opts, mode: { ...MCP_DEFAULTS.mode, ...opts.mode } };
  // [2026-12-31 02:46 AM Johnny Chu - Chu Hoàng Anh] OB-L1 L-315 registry-per-server (L-314 đã dùng cho OB-L3) — fail closed: an app with no actions mounted through mountActions offers no tool (one warning names the fix)
  let warned = false;
  const pool: Pool = () => {
    const m = mountedActions(app);
    if (m) return m;
    if (!warned) { warned = true; app.log.warn({ reason: 'MCP_NO_MOUNTED_ACTIONS' }, 'MCP: no action was mounted on this app with mountActions — /mcp offers no tool. Mount the app\'s actions with mountActions (createServer does) before mountMcpRoutes.'); }
    return [];
  };
  // @bizcity-route: giao thức MCP (JSON-RPC) — mỗi công cụ gọi bên trong đã chạy qua runAction
  app.post('/mcp', {
    preHandler: requireAuthenticated(),
    schema: {
      tags: ['MCP'],
      summary: 'MCP (JSON-RPC 2.0): initialize, tools/list, tools/call — công cụ sinh từ action (bizcity_mcp@1)',
      description: 'Một đối tượng JSON-RPC mỗi yêu cầu, không giữ phiên. Xác thực như API (Bearer phiên hoặc X-Api-Key). Ghi luôn qua xác nhận: confirm_token trong params._meta hoặc arguments.',
    },
    handler: async (req, reply) => {
      const auth = req.auth!;
      const msg = req.body as { jsonrpc?: unknown; id?: unknown; method?: unknown; params?: unknown } | undefined;
      if (!msg || typeof msg !== 'object' || Array.isArray(msg) || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') {
        return rpcError(null, -32600, 'Yêu cầu JSON-RPC không hợp lệ (một đối tượng, jsonrpc = "2.0", có method; không nhận batch)');
      }
      const params = (msg.params ?? {}) as Record<string, unknown>;
      if (msg.id === undefined) return reply.code(202).send(); // thông báo (notifications/initialized…): không trả lời
      const done = (result: unknown) => ({ jsonrpc: '2.0', id: msg.id, result });
      switch (msg.method) {
        case 'initialize':
          return done({
            protocolVersion: typeof params.protocolVersion === 'string' ? params.protocolVersion : PROTOCOL,
            capabilities: { tools: { listChanged: false } },
            serverInfo: { name: o.name, title: o.title, version: BUILD_VERSION.version },
            instructions: o.instructions,
          });
        case 'ping':
          return done({});
        case 'tools/list':
          return done({ tools: visibleTools(pool, auth).map((a) => descriptor(a, o)) });
        case 'tools/call': {
          const r = await runWithActions(pool(), () => callTool(pool, req, auth, params as CallParams), app); // [2026-12-31 03:24 AM Johnny Chu - Chu Hoàng Anh] OB-L1 L-316 registry-per-server — callAction inside the tool sees this server's actions only
          // Nhãn tool chỉ nhận tên công cụ có thật (R-OBS-4: client gửi tên lạ không làm nổ số chuỗi số đo).
          const known = pool().some((a) => isTool(a) && (toolName(a) === params.name || (a.aliases ?? []).some((x) => x.replace(/-/g, '_') === params.name)));
          const result = 'isError' in r ? 'error' : r.structuredContent.complete === false ? 'needs_confirmation' : 'ok';
          metrics.mcpCalls.inc({ tool: known ? String(params.name) : 'unknown', result });
          return done(r);
        }
        default:
          return rpcError(msg.id, -32601, `Không hỗ trợ phương thức ${msg.method}`);
      }
    },
  });
  // [2026-12-28 07:54 PM Johnny Chu - Chu Hoàng Anh] OB-L3 — OB14-R2: người dùng duyệt việc ghi của tác tử (không qua /mcp)
  // @bizcity-route: duyệt việc ghi MCP — kiểm phiên người, băm tham số, một lần; không phải action (không để tác tử gọi qua MCP)
  app.post('/api/v1/mcp/approve', {
    preHandler: requireAuthenticated(),
    schema: { tags: ['MCP'], summary: 'Người dùng (phiên đăng nhập, không phải khoá API, không phải phiên gọi MCP) duyệt một việc ghi MCP đang chờ' },
  }, async (req) => ({ ok: true, data: await runWithActions(pool(), () => approve(pool, authOf(req), req.body), app) })); // [2026-12-31 03:24 AM Johnny Chu - Chu Hoàng Anh] OB-L1 L-316 registry-per-server
}
