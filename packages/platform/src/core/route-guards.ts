// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// @bizcity-layer P permissions
// [2026-12-29 10:36 PM Johnny Chu - Chu Hoàng Anh] AUTHZ-A5 — route tự mở ngoài action mà quên khai quyền: xác thực rồi là gọi được. Ghi lại lúc gắn route, báo kèm tệp:dòng và cách sửa.
/**
 * ROUTES WITHOUT A DECLARED GUARD. Actions check their own permission in `runAction`. A route mounted by hand does not: when its author forgets a guard,
 * any signed-in caller passes. Guards of the core are marked; at mount time each `/api/v1/*` (and `/mcp`) route that is not public and carries no marked
 * guard is remembered with the place that mounted it. `checkRegistry()` reports them; `createServer({ unguardedRoutes: 'refuse' })` does not start with them.
 */
import type { FastifyInstance, RouteOptions } from 'fastify';

type AnyFn = (...args: never[]) => unknown;
const guards = new WeakSet<object>();
/**
 * Mark a preHandler (or a handler that checks the caller itself) as a permission guard, and return it. The core's `require*` functions are already marked.
 * @bizcity-role GRD
 */
export function routeGuard<T extends AnyFn>(fn: T): T { guards.add(fn); return fn; }

/**
 * A hand-mounted route without a guard: method, path and the source line that mounted it (relative to the working directory, when known).
 * @bizcity-role CTR TRS
 */
export interface UnguardedRoute { method: string; url: string; at: string | null }
const found = new Map<FastifyInstance, UnguardedRoute[]>();

const SKIP = /node:|[\\/]node_modules[\\/](?!@bizcity)|[\\/]core[\\/]route-guards\./;
function mountedAt(): string | null {
  const limit = Error.stackTraceLimit;
  Error.stackTraceLimit = 40;
  const lines = (new Error().stack ?? '').split('\n').slice(1);
  Error.stackTraceLimit = limit;
  const line = lines.find((l) => /:\d+:\d+\)?$/.test(l) && !SKIP.test(l));
  const m = line && /(?:\(|at (?:async )?)(?:file:\/\/\/?)?([^()]+):(\d+):\d+\)?$/.exec(line.trim());
  if (!m) return null;
  const norm = (p: string) => decodeURI(p).replaceAll('\\', '/').replace(/^\/(?=[A-Za-z]:)/, '');
  const file = norm(m[1]!), cwd = `${norm(process.cwd())}/`;
  return `${file.startsWith(cwd) ? file.slice(cwd.length) : file}:${m[2]}`;
}

const covered = (url: string): boolean => url.startsWith('/api/v1/') || url === '/mcp';
/**
 * Watch the routes mounted on `app` from now on (called by `authPlugin`). Changes no route and no answer.
 * @bizcity-role GRD RNT
 */
export function watchRoutes(app: FastifyInstance): void {
  const list: UnguardedRoute[] = [];
  found.set(app, list);
  app.addHook('onRoute', (route: RouteOptions) => {
    if (!covered(route.url) || (route.config as { public?: boolean } | undefined)?.public) return;
    const methods = [route.method].flat().filter((m) => m !== 'HEAD' && m !== 'OPTIONS');
    if (!methods.length) return;
    const hooks = [route.onRequest, route.preParsing, route.preValidation, route.preHandler, route.handler].flat();
    if (hooks.some((f) => typeof f === 'function' && guards.has(f))) return;
    const at = mountedAt();
    for (const method of methods) list.push({ method: String(method), url: route.url, at });
  });
  app.addHook('onClose', async () => { found.delete(app); });
}

/**
 * Routes mounted without a guard on the running servers of this process.
 * @bizcity-role TRS GRD
 */
export const unguardedRoutes = (): UnguardedRoute[] => [...found.values()].flat();
