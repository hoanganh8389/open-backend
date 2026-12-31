// [2026-12-31 09:18 PM Johnny Chu - Chu Hoàng Anh] OB-L3 CATALOG-TARBALL (L-334) — the compose tests keep only the core tarballs the app image needs. The list was written
//   by hand (contracts, platform, module-sdk, server) in four tests; #1350 made @bizcity/server depend on @bizcity/catalog, and every compose image then failed
//   to install (ENOENT vendor/bizcity-catalog-*.tgz). Now the list is read from the workspace: the @bizcity packages the template depends on, plus everything
//   they depend on, as their package.json say.
import { readdirSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PACKAGES = fileURLToPath(new URL('../../../', import.meta.url));

/** Names (without `@bizcity/`) of the core packages `roots` need at run time, closed over their `dependencies`. */
export function coreClosure(roots) {
  const seen = new Set();
  const visit = (name) => {
    if (seen.has(name)) return;
    seen.add(name);
    const pj = JSON.parse(readFileSync(path.join(PACKAGES, name, 'package.json'), 'utf8'));
    for (const d of Object.keys(pj.dependencies ?? {})) if (d.startsWith('@bizcity/')) visit(d.slice('@bizcity/'.length));
  };
  for (const r of roots) visit(r.replace(/^@bizcity\//, ''));
  return [...seen].sort();
}

/** Delete from `vendor` every bizcity-*.tgz the app's @bizcity dependencies do not need; returns the names kept. */
export function keepCoreTarballs(vendor, appDeps) {
  const keep = coreClosure(Object.keys(appDeps).filter((d) => d.startsWith('@bizcity/')));
  for (const f of readdirSync(vendor)) if (!keep.some((n) => f.startsWith(`bizcity-${n}-`))) rmSync(path.join(vendor, f));
  return keep;
}
