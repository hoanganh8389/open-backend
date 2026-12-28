// @bizcity-layer S server
// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-28 10:51 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R2 — serve the Open Backend console (mockup o1…o8, docs/ui/CONSOLE.md) as static files under one path.
//   Static files only: no key, token or secret is ever put in a served file (the browser signs in with the core auth routes and holds the token in memory).
//   Fixed list (console-assets.ts), no directory listing; strict CSP with the hash of the one inline script (the import map).
import type { FastifyInstance } from 'fastify';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { CONSOLE_TYPES, consoleAssets } from './console-assets.js';

/**
 * Options of the console: the URL path it is served under (default `/console/`).
 * @bizcity-role CTR UIX
 */
export interface ConsoleOptions { path?: string }

const PATH_RE = /^\/[a-z][a-z0-9-]*\/$/;

/** Mount the console under `opts.path` (default `/console/`). Throws when the path is invalid or a console file is missing. */
export function mountConsole(app: FastifyInstance, opts: ConsoleOptions = {}): void {
  const base = opts.path ?? '/console/';
  if (!PATH_RE.test(base)) throw new Error(`console.path must look like /name/ (got ${JSON.stringify(base)})`);
  const files = new Map<string, { body: Buffer; type: string }>();
  for (const [rel, abs] of consoleAssets()) files.set(rel, { body: readFileSync(abs), type: CONSOLE_TYPES[path.extname(rel)]! });
  const page = files.get('index.html');
  if (!page) throw new Error('console: index.html missing');
  // [2026-12-28 11:09 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R2 — import map built from the served files: one exact entry per web-shell module. A module imported as
  //   `@bizcity/web-shell/i18n` and as `./i18n.js` must be ONE URL, or the browser loads it twice and the React contexts (language, dialogs) split.
  const imports: Record<string, string> = { react: './vendor/react.mjs', 'react/jsx-runtime': './vendor/jsx-runtime.mjs', 'react-dom/client': './vendor/react-dom-client.mjs' };
  for (const rel of [...files.keys()].sort()) if (/^web-shell\/[a-z][a-z0-9-]*\.js$/.test(rel)) { const name = rel.slice('web-shell/'.length, -3); imports[`@bizcity/web-shell/${name}`] = imports[`@bizcity/web-shell/${name}.js`] = `./${rel}`; }
  const map = JSON.stringify({ imports });
  const html = page.body.toString('utf8').replace(/<script type="importmap">[\s\S]*?<\/script>/, () => `<script type="importmap">${map}</script>`);
  if (!html.includes(map)) throw new Error('console: index.html has no <script type="importmap"> to fill');
  const index = { body: Buffer.from(html, 'utf8'), type: page.type };
  files.set('index.html', index);
  const inline = [`'sha256-${createHash('sha256').update(map).digest('base64')}'`];
  const csp = ["default-src 'self'", `script-src 'self' ${inline.join(' ')}`.trim(), "style-src 'self' 'unsafe-inline'", "img-src 'self' data:", "connect-src 'self'",
    "font-src 'self'", "object-src 'none'", "base-uri 'none'", "form-action 'self'", "frame-ancestors 'none'"].join('; ');
  const send = (reply: import('fastify').FastifyReply, f: { body: Buffer; type: string }, html = false) => reply
    .header('content-type', f.type).header('x-content-type-options', 'nosniff').header('referrer-policy', 'no-referrer')
    .header('cache-control', html ? 'no-store' : 'no-cache').header('content-security-policy', csp).header('x-frame-options', 'DENY').send(f.body);
  app.get(base.slice(0, -1), { config: { public: true } }, async (_req, reply) => reply.redirect(base, 302));
  app.get(base, { config: { public: true } }, async (_req, reply) => send(reply, index, true));
  app.get(`${base}*`, { config: { public: true } }, async (req, reply) => {
    const rel = (req.params as { '*': string })['*'];
    const f = rel && !rel.includes('..') && !rel.includes('\\') ? files.get(rel) : undefined;
    if (!f) return reply.code(404).header('content-type', 'text/plain; charset=utf-8').send('Not found');
    return send(reply, f, rel === 'index.html');
  });
}
