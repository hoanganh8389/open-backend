// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-07 11:50 AM Johnny Chu - Chu Hoàng Anh] UAR-AT-01 — the static module list and the app's migration source. Add a module = one import line.
import { fileURLToPath } from 'node:url';
import hello from './modules/hello/module.mjs';

/** Modules written in this repository (the CLI reads this list; packed modules are added by `allModules`). */
export const modules = [hello];
// [2026-12-31 05:10 PM Johnny Chu - Chu Hoàng Anh] OB-L4 ORG-UNITS #1350 — the unit tree (org units of the common catalog, through @bizcity/server/org-units): its catalog.org-unit.* actions
//   go to createServer({ actions }) and its migrations run with the app's. A core without that subpath (0.9.18 and older) has no tree: `orgUnits` is null.
//   BIZCITY_INSTANCE names this installation in the data-authority record (default tarball-app).
const OU = await import('@bizcity/server/org-units').catch((e) => { if (e?.code === 'ERR_PACKAGE_PATH_NOT_EXPORTED' || e?.code === 'ERR_MODULE_NOT_FOUND') return null; throw e; });
export const orgUnits = OU ? OU.orgUnits({ instance: process.env.BIZCITY_INSTANCE || 'tarball-app' }) : null;
export const migrations = [{ name: 'tarball-app', dir: fileURLToPath(new URL('./migrations', import.meta.url)) }, ...(orgUnits?.migrations ?? [])];

// [2026-12-28 07:43 PM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-05 — packed modules installed with `bizcity module install <file.tgz>` (module-artifacts.lock.json): the static
//   list plus every artifact whose folder digest still matches the lock (checked before import; a changed one is skipped with the reason). A core without
//   `@bizcity/module-sdk/artifacts` (0.9.17 and older) has no packed modules, so the list is the static one.
export async function allModules({ log = () => {} } = {}) {
  const A = await import('@bizcity/module-sdk/artifacts').catch(() => null);
  if (!A) return { modules, skipped: [] };
  const { loaded, skipped } = await A.loadModuleArtifacts({ appDir: fileURLToPath(new URL('.', import.meta.url)), log });
  return { modules: [...modules, ...loaded], skipped };
}
