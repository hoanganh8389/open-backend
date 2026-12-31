// [2026-12-31 12:48 PM Johnny Chu - Chu Hoàng Anh] OB-L2 LEAN-CYCLE — bỏ C4 khỏi PR này (OB-L0 2026-12-31: (b2)).
// [2026-12-31 04:14 AM Johnny Chu - Chu Hoàng Anh] OB-L2 LEAN-CYCLE — bốn trong năm vòng import mới mà kiem-lean-code (depcruise no-circular) bắt (L-322): mỗi cạnh đã cắt
//   bằng cách chuyển phần dùng chung xuống lớp dưới. Test giữ từng cạnh không quay lại (đọc dòng import, cả `import type`) và nạp từng mô-đun trong
//   một tiến trình mới (thứ tự nạp đầu tiên khác nhau, không lỗi TDZ / undefined lúc nạp). depcruise đầy đủ vẫn ở kiem-lean-code.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const src = (p) => readFileSync(fileURLToPath(new URL(`../src/${p}`, import.meta.url)), 'utf8');
const imports = (p) => [...src(p).matchAll(/^\s*(?:import|export)\b[^;]*?from\s+'([^']+)'/gms)].map((m) => m[1]);

const CUT = [
  ['C1 authz/types → authz/engine', 'core/authz/types.ts', './engine.js'],
  ['C2 migration-safety → migrate', 'db/migration-safety.ts', './migrate.js'],
  ['C3 role-assignments → authz/store', 'core/security/role-assignments.ts', '../authz/store.js'],
  // C4 workspace/bind → actions: để mở — cách cắt duy nhất tìm được nới kiểu tham số của workspaceWhere (đổi bề mặt API, cần lane T/R quyết chụp + semver).
  ['C5 auth → apps', 'core/auth.ts', './apps.js'],
];

test('LEAN-CYCLE: the four cut edges stay cut (value and type imports)', () => {
  for (const [name, file, target] of CUT) assert.ok(!imports(file).includes(target), `${name}: ${file} imports ${target} again`);
  // the moved pieces are still reachable under their old names (no API change)
  assert.match(src('core/authz/engine.ts'), /export type \{ AuthzTraceStep \}/);
  assert.match(src('db/migrate.ts'), /export \{ migrationChecksum \}/);
  assert.match(src('core/authz/store.ts'), /export \{ parseRuleConditions \}/);
  assert.match(src('core/apps.ts'), /export \{ getAppManifest, listAppManifests, type AppManifest \}/);
});

test('LEAN-CYCLE: each touched module loads first in a fresh process', { timeout: 120_000 }, () => {
  const mods = ['core/authz/types', 'core/authz/engine', 'core/authz/conditions', 'core/authz/store', 'core/security/role-assignments', 'core/workspace/bind',
    'core/actions', 'core/app-registry', 'core/apps', 'core/auth', 'core/events', 'core/settings', 'db/migration-checksum', 'db/migration-safety', 'db/migrate'];
  for (const m of mods) {
    const url = new URL(`../dist/${m}.js`, import.meta.url).href;
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', `await import(${JSON.stringify(url)});`], { encoding: 'utf8' });
    assert.equal(r.status, 0, `${m}: ${r.stderr.slice(0, 400)}`);
  }
});

test('LEAN-CYCLE: moved functions behave as before', async () => {
  const { migrationChecksum } = await import('../dist/db/migrate.js');
  const direct = await import('../dist/db/migration-checksum.js');
  assert.equal(migrationChecksum, direct.migrationChecksum);
  assert.equal(migrationChecksum('a\r\nb'), migrationChecksum('a\nb'), 'CRLF ⇒ LF before hashing');
  assert.equal(migrationChecksum('x'), '2d711642b726b04401627ca9fbac32f5c8530fb1903cc4db02258717921a4881');
  const { parseRuleConditions } = await import('../dist/core/authz/store.js');
  assert.deepEqual(parseRuleConditions({}), { ok: true });
  assert.deepEqual(parseRuleConditions(null), { ok: true });
  assert.equal(parseRuleConditions({ nope: 1 }).ok, false);
  assert.equal(parseRuleConditions({ amount_max: -1 }).ok, false);
  assert.equal(parseRuleConditions({ creator: 'branch', view_window_days: 3 }).ok, true);
  const apps = await import('../dist/core/apps.js'); const reg = await import('../dist/core/app-registry.js');
  assert.equal(apps.getAppManifest, reg.getAppManifest);
});
