// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-28 11:15 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R2 — prepack: copy the console files (list in src/console-assets.ts) into console/ so the packed
//   @bizcity/server serves the console without the monorepo (Q5: no CDN); postpack: remove the copy. Run after `pnpm run build` (needs dist/ and web-shell dist/).
//   The one place that decides what ships; lane R decides how a release runs it.
import { cpSync, mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PKG = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
// [2027-01-01 10:42 PM Johnny Chu - Chu Hoàng Anh] OB-L1 L-430 — DONG_GOI_TARGET: thư mục gói đích (bản chép tạm của dong-goi); không đặt ⇒ thư mục gói này
const OUT = path.join(process.env.DONG_GOI_TARGET ? path.resolve(process.env.DONG_GOI_TARGET) : PKG, 'console');
const mode = process.argv[2];
rmSync(OUT, { recursive: true, force: true });
if (mode === 'copy') {
  const { monorepoConsoleAssets } = await import('../dist/console-assets.js');
  const files = monorepoConsoleAssets();
  for (const [rel, abs] of files) { const to = path.join(OUT, ...rel.split('/')); mkdirSync(path.dirname(to), { recursive: true }); cpSync(abs, to); }
} else if (mode !== 'clean') { console.error('usage: bundle-console.mjs copy|clean'); process.exit(2); }
