// [2026-12-31 09:18 PM Johnny Chu - Chu Hoàng Anh] OB-L3 CATALOG-TARBALL (L-334) — the compose tests' tarball list follows the server's real dependencies (no database, no docker)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { coreClosure } from './fixtures/core-tarballs.mjs';

test('the core tarballs an app with @bizcity/server needs include every @bizcity dependency of the server (catalog since #1350)', () => {
  const keep = coreClosure(['@bizcity/server', '@bizcity/module-sdk']);
  const pj = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  for (const d of Object.keys(pj.dependencies).filter((x) => x.startsWith('@bizcity/'))) assert.ok(keep.includes(d.slice(9)), `${d} is kept`);
  assert.ok(keep.includes('catalog'), 'catalog is kept');
  assert.ok(!keep.includes('cli'), 'the CLI is not part of the image');
});
