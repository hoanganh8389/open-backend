// @bizcity-layer S server
// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-28 10:51 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R2 — serve the Open Backend console (mockup o1…o8, docs/ui/CONSOLE.md) as static files under one path.
//   Static files only: no key, token or secret is ever put in a served file (the browser signs in with the core auth routes and holds the token in memory).
//   Fixed list (console-assets.ts), no directory listing; strict CSP with the hash of the one inline script (the import map).
// [2026-12-28 11:37 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R2 Q3 — owner 2026-12-28: the console is for the highest role only and is NOT SHOWN to anyone else.
//   Server side, not in the UI: every GET under the console path answers the core's own 404 (the same answer as "console off") unless the request carries a valid
//   console pass. The pass is an HttpOnly cookie (Path=<console path>) signed with a key derived from JWT_SECRET; it is issued by POST /api/v1/signin/next only to a
//   signed-in user who holds `permission` (default devtools:read: a high-risk core permission that admin roles hold and no other role gets unless an app grants it).
//   Sign-in lives on a neutral page (`signinPath`, default /signin/) that never names the console: after sign-in it asks /api/v1/signin/next where to go.
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { CONSOLE_TYPES, consoleAssets } from './console-assets.js';
import { routeGuard } from '@bizcity/platform/core/route-guards';

/**
 * Options of the console: the URL path it is served under (default `/console/`), the neutral sign-in page (default `/signin/`)
 * and the permission that opens it (default `devtools:read`, held by admin roles only unless an app grants it).
 * @bizcity-role CTR UIX
 */
export interface ConsoleOptions { path?: string; signinPath?: string; permission?: string }

const PATH_RE = /^\/[a-z][a-z0-9-]*\/$/;
/** Name of the console pass cookie. */
export const CONSOLE_PASS_COOKIE = 'bizcity_console';
/** Lifetime of one console pass (seconds); the console renews it while it is open. */
export const CONSOLE_PASS_TTL_SEC = 3600;
/** Files served only on the sign-in page (never under the console path). */
const SIGNIN_ONLY = new Set(['signin.html', 'signin.mjs']);
/** Files the public sign-in page may load: its own script, React, the web-shell library. The console's own code (app.mjs, model.mjs, console.css) is not among them. */
const isSigninAsset = (rel: string): boolean => rel === 'signin.mjs' || /^vendor\/[a-z-]+\.m?js$/.test(rel) || /^web-shell\/[a-z][a-z0-9-]*\.js$/.test(rel);

const b64 = (b: Buffer | string): string => Buffer.from(b).toString('base64url');

/**
 * Sign / verify a console pass: `<payload>.<hmac>`, payload = base64url JSON { u: actor, t: tenant, e: expiry epoch seconds }.
 * @bizcity-role GRD UIX
 */
export function consolePassCodec(jwtSecret: string) {
  const key = createHmac('sha256', jwtSecret).update('bizcity-console-pass/1').digest();
  const mac = (p: string) => createHmac('sha256', key).update(p).digest();
  return {
    sign(actor: string, tenant: string, nowSec = Math.floor(Date.now() / 1000)): string {
      const p = b64(JSON.stringify({ u: actor, t: tenant, e: nowSec + CONSOLE_PASS_TTL_SEC }));
      return `${p}.${b64(mac(p))}`;
    },
    verify(raw: string | undefined, nowSec = Math.floor(Date.now() / 1000)): boolean {
      if (!raw || raw.length > 512) return false;
      const [p, m, extra] = raw.split('.');
      if (!p || !m || extra !== undefined) return false;
      const want = mac(p);
      const got = Buffer.from(m, 'base64url');
      if (got.length !== want.length || !timingSafeEqual(got, want)) return false;
      try { const v = JSON.parse(Buffer.from(p, 'base64url').toString('utf8')) as { e?: unknown }; return typeof v.e === 'number' && v.e > nowSec; } catch { return false; }
    },
  };
}

const cookieOf = (req: FastifyRequest, name: string): string | undefined => {
  for (const part of String(req.headers.cookie ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return undefined;
};

/**
 * Mount the console under `opts.path` (default `/console/`) and its neutral sign-in page under `opts.signinPath` (default `/signin/`).
 * `jwtSecret` signs the console pass. Throws when a path is invalid or a console file is missing.
 */
export function mountConsole(app: FastifyInstance, opts: ConsoleOptions = {}, jwtSecret = ''): void {
  const base = opts.path ?? '/console/';
  if (!PATH_RE.test(base)) throw new Error(`console.path must look like /name/ (got ${JSON.stringify(base)})`);
  const signinBase = opts.signinPath ?? '/signin/';
  if (!PATH_RE.test(signinBase) || signinBase === base) throw new Error(`console.signinPath must look like /name/ and differ from console.path (got ${JSON.stringify(signinBase)})`);
  const permission = opts.permission ?? 'devtools:read';
  if (!/^[a-z][a-z0-9-]*:[a-z][a-z0-9-]*$/.test(permission)) throw new Error(`console.permission must look like resource:operation (got ${JSON.stringify(permission)})`);
  if (jwtSecret.length < 16) throw new Error('console: a signing secret (JWT_SECRET, ≥ 16 characters) is needed for the console pass');
  const pass = consolePassCodec(jwtSecret);

  const files = new Map<string, { body: Buffer; type: string }>();
  for (const [rel, abs] of consoleAssets()) files.set(rel, { body: readFileSync(abs), type: CONSOLE_TYPES[path.extname(rel)]! });
  // [2026-12-28 11:09 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R2 — import map built from the served files: one exact entry per web-shell module. A module imported as
  //   `@bizcity/web-shell/i18n` and as `./i18n.js` must be ONE URL, or the browser loads it twice and the React contexts (language, dialogs) split.
  const imports: Record<string, string> = { react: './vendor/react.mjs', 'react/jsx-runtime': './vendor/jsx-runtime.mjs', 'react-dom/client': './vendor/react-dom-client.mjs' };
  for (const rel of [...files.keys()].sort()) if (/^web-shell\/[a-z][a-z0-9-]*\.js$/.test(rel)) { const name = rel.slice('web-shell/'.length, -3); imports[`@bizcity/web-shell/${name}`] = imports[`@bizcity/web-shell/${name}.js`] = `./${rel}`; }
  const map = JSON.stringify({ imports });
  const fill = (rel: string, extra: (html: string) => string = (x) => x) => {
    const f = files.get(rel);
    if (!f) throw new Error(`console: ${rel} missing`);
    const html = extra(f.body.toString('utf8').replace(/<script type="importmap">[\s\S]*?<\/script>/, () => `<script type="importmap">${map}</script>`));
    if (!html.includes(map)) throw new Error(`console: ${rel} has no <script type="importmap"> to fill`);
    return { body: Buffer.from(html, 'utf8'), type: f.type };
  };
  // the console page learns where the sign-in page is (it sends people back there when the session ends); the sign-in page learns nothing about the console
  const index = fill('index.html', (html) => html.replace('<meta name="ob-signin" content="">', `<meta name="ob-signin" content="${signinBase}">`));
  const signinIndex = fill('signin.html');
  const csp = ["default-src 'self'", `script-src 'self' 'sha256-${createHash('sha256').update(map).digest('base64')}'`, "style-src 'self' 'unsafe-inline'", "img-src 'self' data:", "connect-src 'self'",
    "font-src 'self'", "object-src 'none'", "base-uri 'none'", "form-action 'self'", "frame-ancestors 'none'"].join('; ');
  const send = (reply: FastifyReply, f: { body: Buffer; type: string }, html = false) => reply
    .header('content-type', f.type).header('x-content-type-options', 'nosniff').header('referrer-policy', 'no-referrer')
    .header('cache-control', html ? 'no-store' : 'no-cache').header('content-security-policy', csp).header('x-frame-options', 'DENY').send(f.body);
  const cookieTail = `Path=${base}; HttpOnly; Secure; SameSite=Strict`;
  // the core's not-found handler: the same answer as a server with the console off
  const hidden = (reply: FastifyReply) => reply.callNotFound();
  const allowed = (req: FastifyRequest) => pass.verify(cookieOf(req, CONSOLE_PASS_COOKIE));

  // ---- the console: shown only with a valid pass ----
  app.get(base.slice(0, -1), { config: { public: true } }, async (req, reply) => (allowed(req) ? reply.redirect(base, 302) : hidden(reply)));
  app.get(base, { config: { public: true } }, async (req, reply) => (allowed(req) ? send(reply, index, true) : hidden(reply)));
  app.get(`${base}*`, { config: { public: true } }, async (req, reply) => {
    if (!allowed(req)) return hidden(reply);
    const rel = (req.params as { '*': string })['*'];
    const f = rel && !rel.includes('..') && !rel.includes('\\') && !SIGNIN_ONLY.has(rel) ? files.get(rel) : undefined;
    if (!f) return hidden(reply);
    return send(reply, rel === 'index.html' ? index : f, rel === 'index.html');
  });

  // ---- the neutral sign-in page (public; names no console) ----
  app.get(signinBase.slice(0, -1), { config: { public: true } }, async (_req, reply) => reply.redirect(signinBase, 302));
  app.get(signinBase, { config: { public: true } }, async (_req, reply) => send(reply, signinIndex, true));
  app.get(`${signinBase}*`, { config: { public: true } }, async (req, reply) => {
    const rel = (req.params as { '*': string })['*'];
    const f = rel && !rel.includes('..') && isSigninAsset(rel) ? files.get(rel) : undefined;
    return f ? send(reply, f) : hidden(reply);
  });

  // ---- where to go after sign-in: the console (with a fresh pass) for the highest role, nothing for everyone else ----
  // A plain route, not an action: it is not in the OpenAPI document, so the document does not name the console. Same 200 shape for every signed-in user.
  app.post('/api/v1/signin/next', routeGuard(async (req: FastifyRequest, reply: FastifyReply) => {
    const a = req.auth;
    reply.header('cache-control', 'no-store');
    if (!a || a.kind !== 'user' || !a.permissions.has(permission as never)) {
      return reply.header('set-cookie', `${CONSOLE_PASS_COOKIE}=; Max-Age=0; ${cookieTail}`).send({ ok: true, data: { next: null } });
    }
    return reply.header('set-cookie', `${CONSOLE_PASS_COOKIE}=${pass.sign(a.actor, String(a.tenantId))}; Max-Age=${CONSOLE_PASS_TTL_SEC}; ${cookieTail}`)
      .send({ ok: true, data: { next: base } });
  }));
  app.post('/api/v1/signin/end', { config: { public: true } }, async (_req, reply) =>
    reply.header('cache-control', 'no-store').header('set-cookie', `${CONSOLE_PASS_COOKIE}=; Max-Age=0; ${cookieTail}`).send({ ok: true, data: { ended: true } }));
}
