// @bizcity-layer S server
// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-28 10:51 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R2 — the ONE list of files the console serves (Q5: shipped inside @bizcity/server, no CDN).
//   Used by the server at run time AND by scripts/bundle-console.mjs (prepack) to copy the same files into <package>/console/. Lane R decides how a release packs it;
//   change the list here only. Packed layout: <package>/console/<rel>. Monorepo layout: console sources in src/console, web-shell dist, React UMD from web-shell's React.
import { existsSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// [2026-12-28 11:37 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R2 Q3 — + signin.html / signin.mjs: the neutral sign-in page (public), the rest is served only with a console pass
/** Files of the console app itself (packages/server/src/console). */
export const CONSOLE_APP_FILES = ['index.html', 'signin.html', 'signin.mjs', 'app.mjs', 'model.mjs', 'console.css', 'vendor/react.mjs', 'vendor/jsx-runtime.mjs', 'vendor/react-dom-client.mjs'] as const;

/** Content type by extension; a file whose extension is not listed is never served. */
export const CONSOLE_TYPES: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
};

const PKG = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Folder of the packed console (`<package>/console`), present in a released tarball. */
export const PACKED_CONSOLE_DIR = path.join(PKG, 'console');

/**
 * Map `relative URL path → absolute file` of every console file. Packed copy first; otherwise the monorepo layout.
 * Throws with the missing piece when neither is complete (run `pnpm run build`).
 */
export function consoleAssets(): Map<string, string> {
  if (existsSync(path.join(PACKED_CONSOLE_DIR, 'index.html'))) return walk(PACKED_CONSOLE_DIR);
  return monorepoConsoleAssets();
}

/** The same files taken from the monorepo: what `bundle-console.mjs copy` writes into `<package>/console`. */
export function monorepoConsoleAssets(): Map<string, string> {
  const out = new Map<string, string>();
  const appDir = path.join(PKG, 'src', 'console');
  for (const f of CONSOLE_APP_FILES) out.set(f, path.join(appDir, ...f.split('/')));
  const ws = path.join(PKG, '..', 'web-shell');
  const wsDist = path.join(ws, 'dist');
  if (!existsSync(wsDist)) throw new Error(`console: @bizcity/web-shell is not built (${wsDist} missing) — run pnpm run build`);
  for (const f of readdirSync(wsDist)) if (/^[a-z][a-z0-9-]*\.js$/.test(f)) out.set(`web-shell/${f}`, path.join(wsDist, f));
  const req = createRequire(path.join(ws, 'package.json'));
  // [2026-12-28 11:23 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R2 — React 18 has no `exports` entry for umd/: take the folder of its main file
  out.set('vendor/react.js', path.join(path.dirname(req.resolve('react')), 'umd', 'react.production.min.js'));
  out.set('vendor/react-dom.js', path.join(path.dirname(req.resolve('react-dom')), 'umd', 'react-dom.production.min.js'));
  const missing = [...out.values()].filter((f) => !existsSync(f));
  if (missing.length) throw new Error(`console: files missing: ${missing.slice(0, 5).join(', ')}`);
  return out;
}

function walk(dir: string, rel = ''): Map<string, string> {
  const out = new Map<string, string>();
  for (const e of readdirSync(path.join(dir, rel), { withFileTypes: true })) {
    const r = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) for (const [k, v] of walk(dir, r)) out.set(k, v);
    else if (CONSOLE_TYPES[path.extname(e.name)]) out.set(r, path.join(dir, ...r.split('/')));
  }
  return out;
}
