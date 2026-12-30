// @bizcity-layer U web-shell
// [2026-12-28 06:12 PM Johnny Chu - Chu Hoàng Anh] OB-L2-OB07 — SDK khách JS/TS nhỏ nhất cho hành trình Lean: đăng nhập, gọi action theo MÃ (Idempotency-Key),
//   danh sách có phân trang theo con trỏ, lỗi có kiểu. Không viết client thứ hai: dựng trên createHttpCall (action-client.ts) và bảng tuyến lấy từ tài liệu
//   OpenAPI của lõi (`x-bizcity-action`, GET /api/v1/openapi.json — chỉ những action người gọi được gọi). Không import React; chạy được ở Node ≥ 18 và trình duyệt.
/**
 * Standalone API client of an Open Backend app.
 *
 *   import { createClient, ApiError } from '@bizcity/web-shell/api-client';
 *   const api = createClient({ base: 'https://app.example.com' });
 *   await api.login({ tenantCode: 'acme', email: 'me@acme.vn', password });
 *   const note = await api.call('lean.note.create', { title: 'Hi' }, { idempotencyKey: 'note-0001' });
 *   for await (const n of api.listAll('lean.note.list', { limit: 50 })) console.log(n.title);
 *
 * Rules:
 *   - Actions are addressed by id. Routes come from the server's OpenAPI document for the current caller (reloaded after login / logout,
 *     and once when an id is unknown), or from `routes` given by the app.
 *   - Writes send an `Idempotency-Key`: the one passed in `call(..., { idempotencyKey })` (resend the same key to retry safely), else a fresh one.
 *   - Session refresh: `login` keeps the refresh token (body transport by default). A call that gets 401 on a session token refreshes ONCE through
 *     `core.auth.refresh` (token rotation) and retries once with the same Idempotency-Key; concurrent 401s share one refresh (no refresh storm).
 *     A failed refresh clears the session and throws the refresh error. `onSession` receives every new token pair (persist it yourself).
 *   - Every failure is an `ApiError` with the server's `code`, `message`, `status`, `requestId`, `details`; non-JSON replies are `NETWORK_ERROR`.
 */
import { createHttpCall, type ActionRoute, type ActionRoutes } from './action-client.js';

/**
 * Error thrown by the API client: stable `code` (server error code, or `NETWORK_ERROR` / `NOT_FOUND` client-side), HTTP `status` (0 when no request was sent),
 * user-facing `message`, `requestId` and `details` as the server returned them.
 * @bizcity-role CTR INT
 */
export class ApiError extends Error {
  readonly code: string;
  readonly status: number;
  readonly requestId?: string;
  readonly details?: Record<string, unknown>;
  constructor(e: { code: string; message: string; status: number; requestId?: string; details?: Record<string, unknown> }) {
    super(e.message);
    this.name = 'ApiError';
    this.code = e.code; this.status = e.status;
    if (e.requestId !== undefined) this.requestId = e.requestId;
    if (e.details !== undefined) this.details = e.details;
  }
}
/**
 * True when `e` is an `ApiError` (optionally with the given code).
 * @bizcity-role INT
 */
export const isApiError = (e: unknown, code?: string): e is ApiError => e instanceof ApiError && (code === undefined || e.code === code);

const toApiError = (e: unknown): ApiError => {
  if (e instanceof ApiError) return e;
  const x = (e ?? {}) as { code?: string; message?: string; status?: number; requestId?: string; details?: Record<string, unknown> };
  return new ApiError({ code: x.code ?? 'NETWORK_ERROR', message: x.message ?? String(e), status: x.status ?? 0, ...(x.requestId ? { requestId: x.requestId } : {}), ...(x.details ? { details: x.details } : {}) });
};

/**
 * The part of an OpenAPI document the client reads: each operation's `x-bizcity-action` (action id, effect).
 * @bizcity-role CTR
 */
export interface OpenApiLike { paths?: Record<string, Record<string, { 'x-bizcity-action'?: { id: string; effect?: string } } | undefined>> }
// [2026-12-28 06:21 PM Johnny Chu - Chu Hoàng Anh] OB07-R1 — tuyến của phiên luôn có (bảng tuyến cố định của app có thể thiếu); vé hết hạn đọc từ exp của JWT (không kiểm chữ ký)
const AUTH_ROUTES: ActionRoutes = {
  'core.auth.login': { method: 'POST', path: '/api/v1/auth/login' },
  'core.auth.refresh': { method: 'POST', path: '/api/v1/auth/refresh' },
  'core.auth.logout': { method: 'POST', path: '/api/v1/auth/logout' },
};
const SKEW_MS = 5_000;
const expiredJwt = (t: string | undefined): boolean => {
  const part = t?.split('.')[1];
  if (!part || t!.split('.').length !== 3) return false;
  try {
    const json = JSON.parse(globalThis.atob(part.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(part.length / 4) * 4, '='))) as { exp?: unknown };
    return typeof json.exp === 'number' && json.exp * 1000 <= Date.now() + SKEW_MS;
  } catch { return false; }
};
const METHODS: Record<string, ActionRoute['method']> = { get: 'GET', post: 'POST', put: 'PUT', patch: 'PATCH', delete: 'DELETE' };

/**
 * Turn an Open Backend OpenAPI document into the action-id ⇒ route table of `createHttpCall` (`{id}` ⇒ `:id`; read actions are not writes).
 * @bizcity-role INT
 */
export function routesFromOpenApi(doc: OpenApiLike): ActionRoutes {
  const out: ActionRoutes = {};
  for (const [path, ops] of Object.entries(doc.paths ?? {})) {
    for (const [m, op] of Object.entries(ops ?? {})) {
      const meta = op?.['x-bizcity-action'];
      const method = METHODS[m];
      if (!meta?.id || !method) continue;
      out[meta.id] = { method, path: path.replace(/\{([A-Za-z_][A-Za-z0-9_]*)\}/g, ':$1'), write: meta.effect ? meta.effect !== 'read' : method !== 'GET' };
    }
  }
  return out;
}

/**
 * Options of `createClient`: API origin, optional session token or API key, custom `fetch`, idempotency key generator and a fixed route table.
 * @bizcity-role CTR
 */
export interface ClientOptions {
  /** API origin, e.g. `https://app.example.com` ('' = same origin). */
  base?: string;
  /** Session token (from `login`) or API key sent as `Authorization: Bearer`. */
  token?: string;
  /** API key sent as `x-api-key`. */
  apiKey?: string;
  fetch?: typeof fetch;
  /** Default Idempotency-Key generator (crypto.randomUUID). */
  idempotencyKey?: () => string;
  /** Fixed route table; when given the client never fetches the OpenAPI document. */
  routes?: ActionRoutes;
  // [2026-12-28 06:19 PM Johnny Chu - Chu Hoàng Anh] OB07-R1 — làm mới phiên: vé làm mới đã lưu, nơi giữ vé (body | cookie), móc nhận cặp vé mới
  /** Refresh token of a stored session (with `token`). */
  refreshToken?: string;
  /** Where the server keeps the refresh token: `body` (default; Node, mobile) or `cookie` (same-origin browser, HttpOnly cookie). */
  refreshTransport?: 'body' | 'cookie';
  /** Called with every new session (login, refresh; without `refreshToken` when another client had just used it: drop the stored one, sign in again when the access token expires) and with `null` when it ends (logout, failed refresh). */
  onSession?: (s: Session | null) => void;
}
/**
 * Session tokens held by the client: access token, its expiry, and the refresh token (body transport only).
 * @bizcity-role CTR
 */
export interface Session { accessToken: string; expiresAt?: string; refreshToken?: string; refreshExpiresAt?: string }
/**
 * One page of a list action: rows, the cursor of the next page (`null` = last page) and the total when the server computed it.
 * @bizcity-role CTR
 */
export interface ListPage<T> { items: T[]; nextCursor: string | null; total?: number }
/**
 * Client returned by `createClient`.
 * @bizcity-role CTR INT
 */
export interface ApiClient {
  /** `core.auth.login`; keeps the access token for later calls. */
  login(input: { tenantCode: string; email: string; password: string }): Promise<{ accessToken: string } & Record<string, unknown>>;
  /** `core.auth.logout`; forgets the token. */
  logout(): Promise<void>;
  /** Current token (session or API key), if any. */
  token(): string | undefined;
  /** Refresh the session now (`core.auth.refresh`); concurrent callers share one request. */
  refresh(): Promise<Session>;
  /** Route table in use (fetched from the OpenAPI document if needed). */
  routes(): Promise<ActionRoutes>;
  /** Call an action by id; returns its output. Writes carry `idempotencyKey` (given or fresh). */
  call<T = unknown>(actionId: string, input?: Record<string, unknown>, opts?: { idempotencyKey?: string }): Promise<T>;
  /** One page of a list action (`limit`, `cursor` and filters in `input`). */
  list<T = Record<string, unknown>>(actionId: string, input?: Record<string, unknown>): Promise<ListPage<T>>;
  /** Every row of a list action, page after page. */
  listAll<T = Record<string, unknown>>(actionId: string, input?: Record<string, unknown>): AsyncGenerator<T, void, undefined>;
}

// [2026-12-31 03:10 AM Johnny Chu - Chu Hoàng Anh] OB07-R2 — typed calls: `bizcity client types` writes `Actions` (id ⇒ { input; output }) from the app's
//   OpenAPI; `createClient<Actions>()` checks the id, the input and the output at compile time. Same runtime; without a type argument nothing changes.
/**
 * Shape of an action map written by `bizcity client types`: action id ⇒ its input and output types.
 * @bizcity-role CTR
 */
export type ActionMapOf<A> = { [K in keyof A]: { input: unknown; output: unknown } };
/** Row type of a list action's output (`{ data: Row[]; meta }`); other shapes ⇒ a plain record. */
type RowOf<O> = O extends { data?: ReadonlyArray<infer R> | null } ? R : Record<string, unknown>;
/** Arguments of `call`: the input may be left out only when every field of it is optional. */
type CallArgs<I> = {} extends I ? [input?: I, opts?: { idempotencyKey?: string }] : [input: I, opts?: { idempotencyKey?: string }];
/**
 * Client returned by `createClient<Actions>()`: `call`, `list` and `listAll` take only ids of `A`, check the input and return the output type.
 * @bizcity-role CTR INT
 */
export interface TypedApiClient<A extends ActionMapOf<A>> extends Omit<ApiClient, 'call' | 'list' | 'listAll'> {
  /** Call an action by id with its typed input; returns its typed output. Writes carry `idempotencyKey` (given or fresh). */
  call<K extends keyof A & string>(actionId: K, ...args: CallArgs<A[K]['input']>): Promise<A[K]['output']>;
  /** One page of a list action; `limit`, `cursor` and filters in `input`. */
  list<K extends keyof A & string>(actionId: K, input?: Partial<A[K]['input']> & { limit?: number; cursor?: string }): Promise<ListPage<RowOf<A[K]['output']>>>;
  /** Every row of a list action, page after page. */
  listAll<K extends keyof A & string>(actionId: K, input?: Partial<A[K]['input']> & { limit?: number }): AsyncGenerator<RowOf<A[K]['output']>, void, undefined>;
}

/**
 * Create an API client of an Open Backend app (login, call actions by id with Idempotency-Key, cursor paging, typed errors).
 * With a type argument (`createClient<Actions>()`, types from `bizcity client types`) calls are checked at compile time.
 * @bizcity-role INT RNT
 */
export function createClient(o?: ClientOptions): ApiClient;
export function createClient<A extends ActionMapOf<A>>(o?: ClientOptions): TypedApiClient<A>;
export function createClient(o: ClientOptions = {}): ApiClient {
  const base = (o.base ?? '').replace(/\/+$/, '');
  const f = o.fetch ?? globalThis.fetch.bind(globalThis);
  const gen = o.idempotencyKey ?? (() => globalThis.crypto.randomUUID());
  let token = o.token;
  // [2026-12-28 06:19 PM Johnny Chu - Chu Hoàng Anh] OB07-R1
  let refreshToken = o.refreshToken;
  const transport = o.refreshTransport ?? 'body';
  let refreshing: Promise<Session> | null = null;
  const canRefresh = (): boolean => transport === 'cookie' || !!refreshToken;
  const setSession = (s: (Session & Record<string, unknown>) | null): void => {
    // [2026-12-28 11:36 PM Johnny Chu - Chu Hoàng Anh] AUTH-GRACE (ADR-0027) — trả lời không kèm vé làm mới (một cửa sổ khác vừa đổi vé này) ⇒ BỎ vé cũ: gửi lại sau đó là đăng xuất cả họ phiên
    token = s?.accessToken; refreshToken = s?.refreshToken;
    cache = o.routes ?? null;
    o.onSession?.(s ? { accessToken: s.accessToken, ...(s.expiresAt ? { expiresAt: s.expiresAt } : {}), ...(refreshToken ? { refreshToken } : {}), ...(s.refreshExpiresAt ? { refreshExpiresAt: s.refreshExpiresAt } : {}) } : null);
  };
  let cache: ActionRoutes | null = o.routes ?? null;
  const headers = (): Record<string, string> => ({ ...(token ? { authorization: `Bearer ${token}` } : {}), ...(o.apiKey ? { 'x-api-key': o.apiKey } : {}) });

  const loadRoutes = async (): Promise<ActionRoutes> => {
    if (o.routes) return o.routes;
    let res: Response;
    try { res = await f(`${base}/api/v1/openapi.json`, { headers: { accept: 'application/json', ...headers() } }); } catch (e) { throw toApiError({ code: 'NETWORK_ERROR', message: (e as Error)?.message ?? String(e), status: 0 }); }
    let doc: unknown = null;
    try { doc = await res.json(); } catch { doc = null; }
    if (!res.ok || !doc || typeof doc !== 'object') {
      const err = (doc as { error?: { code?: string; message?: string; requestId?: string } } | null)?.error;
      throw new ApiError({ code: err?.code ?? 'NETWORK_ERROR', message: err?.message ?? `OpenAPI document unavailable (HTTP ${res.status})`, status: res.status, ...(err?.requestId ? { requestId: err.requestId } : {}) });
    }
    return routesFromOpenApi(doc as OpenApiLike);
  };
  const routes = async (): Promise<ActionRoutes> => (cache ??= await loadRoutes());

  const send = async <T>(actionId: string, input: Record<string, unknown>, key: string): Promise<T> => {
    let r = actionId.startsWith('core.auth.') && AUTH_ROUTES[actionId] ? AUTH_ROUTES : await routes();
    // Routes depend on the caller: an unknown id gets one reload before NOT_FOUND.
    if (!r[actionId] && !o.routes) { cache = null; r = await routes(); }
    const run = createHttpCall({ ...AUTH_ROUTES, ...r }, { base, fetch: f, headers, idempotencyKey: () => key });
    try { return (await run(actionId, input)) as T; } catch (e) { throw toApiError(e); }
  };

  // [2026-12-28 06:19 PM Johnny Chu - Chu Hoàng Anh] OB07-R1 — MỘT lần làm mới cho mọi lời gọi cùng lúc (single-flight); thất bại ⇒ xoá phiên
  const refresh = (): Promise<Session> => (refreshing ??= (async () => {
    try {
      const out = await send<Session & Record<string, unknown>>('core.auth.refresh', { ...(transport === 'body' ? { refreshToken } : {}), refreshTransport: transport }, gen());
      setSession(out);
      return { accessToken: out.accessToken, ...(refreshToken ? { refreshToken } : {}) };
    } catch (e) {
      setSession(null);
      throw e;
    } finally { refreshing = null; }
  })());

  const call = async <T>(actionId: string, input: Record<string, unknown> = {}, opts: { idempotencyKey?: string } = {}): Promise<T> => {
    const key = opts.idempotencyKey ?? gen(); // the retry after a refresh reuses the same key
    // [2026-12-28 06:21 PM Johnny Chu - Chu Hoàng Anh] OB07-R1 — vé truy cập đã hết hạn (exp) ⇒ làm mới TRƯỚC khi gọi (vé hết hạn xem OpenAPI như khách, thiếu tuyến)
    if (!actionId.startsWith('core.auth.') && canRefresh() && expiredJwt(token)) await refresh();
    const used = token;
    try {
      return await send<T>(actionId, input, key);
    } catch (e) {
      const err = toApiError(e);
      if (err.status !== 401 || !used || actionId.startsWith('core.auth.') || !canRefresh()) throw err;
      // Another call already rotated the token ⇒ just retry with the new one; else refresh (shared).
      if (token === used) await refresh();
      return send<T>(actionId, input, key);
    }
  };

  const list = async <T>(actionId: string, input: Record<string, unknown> = {}): Promise<ListPage<T>> => {
    const out = await call<{ data?: T[]; meta?: { nextCursor?: string | null; total?: number } }>(actionId, input);
    if (!out || !Array.isArray(out.data)) throw new ApiError({ code: 'VALIDATION_ERROR', message: `${actionId} is not a list action`, status: 0 });
    return { items: out.data, nextCursor: out.meta?.nextCursor ?? null, ...(typeof out.meta?.total === 'number' ? { total: out.meta.total } : {}) };
  };

  return {
    async login(input) {
      const out = await call<{ accessToken: string } & Record<string, unknown>>('core.auth.login', { ...input, refreshTransport: transport });
      refreshToken = undefined;
      setSession(out);
      return out;
    },
    async logout() {
      try { await call('core.auth.logout', {}); } finally { setSession(null); }
    },
    token: () => token,
    refresh,
    routes,
    call,
    list,
    async *listAll<T>(actionId: string, input: Record<string, unknown> = {}) {
      let cursor: string | undefined;
      for (;;) {
        const page = await list<T>(actionId, { ...input, ...(cursor ? { cursor } : {}) });
        for (const row of page.items) yield row;
        if (!page.nextCursor) return;
        cursor = page.nextCursor;
      }
    },
  };
}
