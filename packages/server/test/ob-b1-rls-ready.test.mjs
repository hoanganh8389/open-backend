// [2026-12-28 10:19 PM Johnny Chu - Chu Hoàng Anh] OB-B1 — readiness bắt RLS mở do migration app định nghĩa lại bizcity_tenant_visible SAU lõi 0039 (kiểu open-ketoan 0041), Postgres thật, tiến trình thật.
//   Lõi 0001…0039 ⇒ rls pass. Migration app 0041 (thân cũ "COALESCE(…, true)") ⇒ rls fail, readiness không đạt, gợi ý nêu tên hàm + "an app migration redefined it fail-open".
//   Migration app 0042 trả thân 0039 ⇒ pass. Đỏ trước bản sửa: máy chủ cũ không có khoá `rls` ⇒ readiness vẫn đạt với hàm mở.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { csdlMoi, skip } from '../../platform/test/_csdl.mjs';

const url = await csdlMoi('oc_t_ob_b1_ready');
const FIX = fileURLToPath(new URL('./fixtures/ob-b1-ready.mjs', import.meta.url));
const CORE_0039 = fileURLToPath(new URL('../../platform/db/migrations/0039_platform_dong_khi_thieu_don_vi.sql', import.meta.url));
const OPEN = "CREATE OR REPLACE FUNCTION bizcity_tenant_visible(row_tenant bigint) RETURNS boolean LANGUAGE sql STABLE PARALLEL SAFE AS $$\n  SELECT COALESCE(NULLIF(current_setting('bizcity.tenant_id', true), '')::bigint = row_tenant, true)\n$$;\n";

function ready(dir) {
  const env = { ...process.env, DATABASE_URL: url, OB_B1_APP_DIR: dir };
  delete env.DB_SET_ROLE;
  const r = spawnSync(process.execPath, [FIX], { env, encoding: 'utf8', timeout: 120_000 });
  const line = r.stdout.split('\n').find((l) => l.startsWith('READY '));
  assert.ok(line, r.stdout + r.stderr);
  return JSON.parse(line.slice(6));
}

test('readiness: RLS mở khi thiếu đơn vị (migration app định nghĩa lại hàm sau lõi) ⇒ fail có gợi ý; trả thân 0039 ⇒ pass', { skip, timeout: 300_000 }, async () => {
  const { runMigrations } = await import('@bizcity/platform/db/migrate');
  const { PLATFORM_MIGRATIONS_DIR } = await import('@bizcity/platform/db/paths');
  const dir = path.join(mkdtempSync(path.join(tmpdir(), 'ob-b1-ready-')), 'migrations'); mkdirSync(dir);
  const apply = () => runMigrations(() => {}, { connectionString: url, sources: [{ name: 'core', dir: PLATFORM_MIGRATIONS_DIR }, { name: 'app', dir }] });

  await apply();
  const clean = ready(dir);
  assert.equal(clean.checks.rls, 'pass', JSON.stringify(clean.checks));

  writeFileSync(path.join(dir, '0041_app_co_lap_mo.sql'), OPEN);
  assert.deepEqual(await apply(), ['0041_app_co_lap_mo.sql'], 'migration app áp SAU lõi 0039');
  const open = ready(dir);
  assert.equal(open.ok, false, JSON.stringify(open.checks));
  assert.match(open.checks.rls, /^fail: UAR_RLS_FAIL_OPEN public\.bizcity_tenant_visible\(bigint\) returns true \(not false\) with no tenant and no system scope — an app migration redefined it fail-open/);
  assert.match(open.checks.rls, /0039/);

  writeFileSync(path.join(dir, '0042_app_tra_than_loi.sql'), readFileSync(CORE_0039, 'utf8'));
  await apply();
  const back = ready(dir);
  assert.equal(back.checks.rls, 'pass', JSON.stringify(back.checks));
});
