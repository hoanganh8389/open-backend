// [2026-12-29 02:49 AM Johnny Chu - Chu Hoàng Anh] CER-06A (PHASE-009 doc 62 §6) — vòng đời gói module trên H2, Postgres thật, vai ứng dụng oc_app:
//   cài gói v1.0.0 (băm D1, migration riêng mod_<khoá>) trên CSDL sạch · ghi dữ liệu hai đơn vị · cài lại cùng D1 ⇒ unchanged, không áp migration nào ·
//   nâng N-1 → N (v1.1.0, băm D2, migration cộng thêm) ⇒ upgraded, dữ liệu giữ nguyên + cột mới có giá trị · cài lại gói CŨ D1 ⇒ TỪ CHỐI hạ cấp (MODULE_DOWNGRADE),
//   không đổi sổ / lock / thư mục (đỏ-trước: trước lát này installArtifact ghi "upgrade" 1.1.0 → 1.0.0) · gỡ mềm rồi cài lại D2 ⇒ reinstall, dữ liệu còn ·
//   sao lưu ⇒ khôi phục vào CSDL tạm: sổ module (bản, băm), sổ migration và dữ liệu của module khớp nguồn.
//   Mỗi lần cài / mỗi lượt app chạy là MỘT tiến trình (fixtures/cer06a-op.mjs), như `bizcity module install` và một lần khởi động app.
//   Chỉ H2 với module thử — không nói gì về Mua hàng thật (H1) hay open-kiot (H3).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { base, csdlMoi, skip as noDb, themDonVi, HAU_TO } from '../../platform/test/_csdl.mjs';
import { packModule } from '../src/module-pack.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CT = process.env.TEST_PG_CONTAINER || 'oc-test-pg';
const coDocker = !!base && spawnSync('docker', ['exec', CT, 'pg_dump', '--version'], { encoding: 'utf8' }).status === 0;
const skip = noDb || (!coDocker && `không có container ${CT} có pg_dump (đặt TEST_PG_CONTAINER) — phần sao lưu / khôi phục không chạy được`);
const url = noDb ? null : await csdlMoi('oc_t_cer_06a');
const KEY = `kho06a-${HAU_TO || 'x'}`; // vai mod_<khoá> là của cả máy chủ ⇒ khoá riêng theo worktree
const SCHEMA = `mod_${KEY.replace(/-/g, '_')}`;
const BACKUP_OP = fileURLToPath(new URL('../../server/test/fixtures/backup-op.mjs', import.meta.url));
const LIFE_OP = fileURLToPath(new URL('./fixtures/cer06a-op.mjs', import.meta.url));
let TMP, APP, tA, tB;

const q = async (conn, text, params = []) => { const c = new pg.Client({ connectionString: conn }); await c.connect(); try { return (await c.query(text, params)).rows; } finally { await c.end(); } };
/** Một tiến trình node: `role` = vai của pool lõi (oc_app cho app; không đặt cho sao lưu như người vận hành). */
const proc = (script, arg, role) => {
  const env = { ...process.env, DATABASE_URL: url, NODE_ENV: 'test', OTEL_SDK_DISABLED: 'true' };
  if (role) env.DB_SET_ROLE = role; else delete env.DB_SET_ROLE;
  const r = spawnSync(process.execPath, [script, JSON.stringify(arg)], { env, encoding: 'utf8', timeout: 240_000 });
  try { return JSON.parse(r.stdout); } catch { throw new Error(`tiến trình không trả JSON (mã ${r.status}): ${(r.stderr || r.stdout).slice(-800)}`); }
};
const life = (arg) => { const r = proc(LIFE_OP, { appDir: APP, key: KEY, ...arg }, 'oc_app'); assert.equal(r.ok, true, JSON.stringify(r.error)); return r.data; };
const install = (pack) => life({ op: 'install', target: pack.out });
const addItem = (tenantId, actor, input, idem) => life({ op: 'add', tenantId: String(tenantId), actor, input, idem });

/** Gói module thử: bảng `items` (RLS theo đơn vị) + action thêm dòng qua ctx.data.module; v1.1.0 thêm migration cộng cột `unit`. */
function source(version) {
  const src = path.join(TMP, 'src', version, KEY);
  mkdirSync(path.join(src, 'migrations'), { recursive: true });
  const v2 = version !== '1.0.0';
  writeFileSync(path.join(src, 'bizcity.module.json'), JSON.stringify({
    contract: 'bizcity_module@1', id: `cer.${KEY}`, kind: 'module', key: KEY, version, label: 'Kho mẫu (CER-06A test)',
    description: 'Lifecycle test module for the H2 reference host (CER-06A).', owners: ['@lane-t'], standard: '^1.0',
    actions: [`${KEY}.item.add`],
  }, null, 2));
  writeFileSync(path.join(src, 'migrations', '0001_items.sql'), `CREATE TABLE items (id serial PRIMARY KEY, tenant_id bigint NOT NULL, name text NOT NULL, qty int NOT NULL);
ALTER TABLE items ENABLE ROW LEVEL SECURITY; ALTER TABLE items FORCE ROW LEVEL SECURITY;
CREATE POLICY items_dv ON items USING (bizcity_tenant_visible(tenant_id));
`);
  if (v2) writeFileSync(path.join(src, 'migrations', '0002_items_unit.sql'), `ALTER TABLE items ADD COLUMN unit text NOT NULL DEFAULT 'cai';
`);
  writeFileSync(path.join(src, 'module.mjs'), `import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineModule, defineAction, z, sql } from '@bizcity/module-sdk';
const manifest = JSON.parse(readFileSync(new URL('./bizcity.module.json', import.meta.url), 'utf8'));
const add = defineAction({ id: '${KEY}.item.add', title: 'Thêm hàng', permission: 'documents:write', effect: 'write', idempotency: 'required', sideEffects: ['documents'],
  input: z.object({ name: z.string().min(1).max(64), qty: z.number().int().min(1)${v2 ? ", unit: z.string().min(1).max(16).optional()" : ''} }),
  output: z.object({ id: z.number().int() }), expose: { http: { method: 'POST', path: '/api/v1/${KEY}/items' } },
  async handler(ctx, input) {
    const r = await ctx.data.module((tx) => ${v2
    ? "sql`INSERT INTO " + SCHEMA + ".items (tenant_id, name, qty, unit) VALUES (${ctx.tenant.id}::bigint, ${input.name}, ${input.qty}, ${input.unit ?? 'cai'}) RETURNING id`.execute(tx)"
    : "sql`INSERT INTO " + SCHEMA + ".items (tenant_id, name, qty) VALUES (${ctx.tenant.id}::bigint, ${input.name}, ${input.qty}) RETURNING id`.execute(tx)"});
    return { id: r.rows[0].id };
  } });
export default { ...defineModule({ manifest, actions: [add] }), migrations: [fileURLToPath(new URL('./migrations/', import.meta.url))], dir: fileURLToPath(new URL('.', import.meta.url)) };
`);
  return src;
}
const regRow = async () => (await q(url, 'SELECT version, build_hash, status FROM module_registry WHERE key = $1', [KEY]))[0];
const migs = async (conn = url) => (await q(conn, 'SELECT name FROM schema_migrations WHERE module = $1 ORDER BY name', [KEY])).map((r) => r.name);
const items = async (conn = url) => q(conn, `SELECT tenant_id::text t, name, qty FROM ${SCHEMA}.items ORDER BY id`);
const lockOf = async () => (await import('@bizcity/module-sdk/artifacts')).readArtifactLock(APP).modules.find((m) => m.key === KEY);
const dirHash = async () => (await import('@bizcity/module-sdk/artifacts')).hashModuleDir(path.join(APP, 'modules', KEY));

before(async () => {
  if (skip) return;
  TMP = mkdtempSync(path.join(HERE, '.tmp-06a-')); // trong cây repo: gói nạp được @bizcity/module-sdk như app
  APP = path.join(TMP, 'h2'); mkdirSync(APP, { recursive: true });
  const { runMigrations } = await import('@bizcity/platform/db/migrate');
  const { PLATFORM_MIGRATIONS_DIR } = await import('@bizcity/platform/db/paths');
  const H2 = await import('../../../examples/h2-reference-host/host.mjs');
  await runMigrations(() => {}, { connectionString: url, sources: [{ name: 'core', dir: PLATFORM_MIGRATIONS_DIR }, ...H2.H2_MIGRATIONS] });
  tA = await themDonVi(url, 'cer06a-a');
  tB = await themDonVi(url, 'cer06a-b');
});
after(() => { if (TMP) rmSync(TMP, { recursive: true, force: true }); });

test('CER-06A: cài sạch · cài lại idempotent · nâng N-1 → N giữ dữ liệu · từ chối hạ cấp · gỡ mềm rồi cài lại · sao lưu + khôi phục khớp', { skip, timeout: 900_000 }, async () => {
  // ① cài gói v1.0.0 (D1) trên CSDL sạch: chưa có dòng sổ, chưa có schema
  assert.equal(await regRow(), undefined);
  assert.deepEqual(await q(url, 'SELECT 1 FROM pg_namespace WHERE nspname = $1', [SCHEMA]), []);
  const p1 = packModule(source('1.0.0'), { out: path.join(TMP, 'pack1'), sourceCommit: '1'.repeat(40) });
  assert.deepEqual(p1.errors, []);
  const D1 = p1.artifact.sha256;
  const i1 = install(p1);
  assert.deepEqual(i1.errors, []); assert.deepEqual(i1.installed, [KEY]);
  assert.deepEqual(await regRow(), { version: '1.0.0', build_hash: D1, status: 'active' });
  assert.deepEqual(await migs(), [`${KEY}/0001_items.sql`]);

  // ② app ghi dữ liệu qua action của gói (vai oc_app → mod_<khoá>_rw, RLS theo đơn vị)
  addItem(tA, 1, { name: 'bút', qty: 3 }, 'a-1');
  addItem(tA, 1, { name: 'vở', qty: 5 }, 'a-2');
  addItem(tB, 2, { name: 'thước', qty: 1 }, 'b-1');
  assert.deepEqual(await items(), [{ t: String(tA), name: 'bút', qty: 3 }, { t: String(tA), name: 'vở', qty: 5 }, { t: String(tB), name: 'thước', qty: 1 }]);

  // ③ cài lại CÙNG D1 ⇒ unchanged, không áp migration nào, dữ liệu nguyên
  const i1b = install(p1);
  assert.deepEqual(i1b.errors, []); assert.ok(i1b.unchanged.includes(KEY));
  assert.deepEqual(await migs(), [`${KEY}/0001_items.sql`]);
  assert.equal((await items()).length, 3);

  // ④ nâng N-1 → N: v1.1.0 (D2), migration cộng cột ⇒ upgraded, dữ liệu giữ, cột mới có giá trị mặc định
  const p2 = packModule(source('1.1.0'), { out: path.join(TMP, 'pack2'), sourceCommit: '2'.repeat(40) });
  assert.deepEqual(p2.errors, []);
  const D2 = p2.artifact.sha256;
  assert.notEqual(D2, D1);
  const i2 = install(p2);
  assert.deepEqual(i2.errors, []); assert.deepEqual(i2.upgraded, [{ key: KEY, from: '1.0.0', to: '1.1.0' }]);
  assert.deepEqual(await regRow(), { version: '1.1.0', build_hash: D2, status: 'active' });
  assert.deepEqual(await migs(), [`${KEY}/0001_items.sql`, `${KEY}/0002_items_unit.sql`]);
  assert.deepEqual((await lockOf()).previous, { version: '1.0.0', sha256: D1 });
  assert.deepEqual((await q(url, `SELECT name, unit FROM ${SCHEMA}.items ORDER BY id`)).map((r) => [r.name, r.unit]), [['bút', 'cai'], ['vở', 'cai'], ['thước', 'cai']]);
  addItem(tA, 1, { name: 'giấy', qty: 2, unit: 'ram' }, 'a-3');
  assert.equal((await q(url, `SELECT unit FROM ${SCHEMA}.items WHERE name = 'giấy'`))[0].unit, 'ram');

  // ⑤ ĐỎ-TRƯỚC: cài lại gói CŨ D1 sau khi đã nâng ⇒ từ chối hạ cấp; sổ / lock / thư mục giữ D2 (dữ liệu đã migrate thì khôi phục bằng bản sao lưu, không bằng hạ mã)
  const down = proc(LIFE_OP, { appDir: APP, key: KEY, op: 'install', target: p1.out }, 'oc_app');
  assert.equal(down.ok, true, JSON.stringify(down.error));
  assert.ok((down.data.errors ?? []).some((e) => new RegExp(`${KEY}: .*hạ cấp 1\\.1\\.0 → 1\\.0\\.0.*MODULE_DOWNGRADE`).test(e)), JSON.stringify(down.data));
  assert.deepEqual(await regRow(), { version: '1.1.0', build_hash: D2, status: 'active' });
  assert.equal((await lockOf()).sha256, D2);
  assert.equal(await dirHash(), D2);

  // ⑥ gỡ mềm ⇒ disabled, dữ liệu còn; gỡ lại ⇒ unchanged; cài lại D2 ⇒ reinstall, không áp migration mới
  const u1 = life({ op: 'uninstall' });
  assert.deepEqual(u1.errors, []); assert.deepEqual(u1.uninstalled, [KEY]);
  assert.equal((await regRow()).status, 'disabled');
  assert.deepEqual(life({ op: 'uninstall' }).unchanged, [KEY]);
  assert.equal((await items()).length, 4, 'gỡ mềm không xoá dữ liệu');
  const re = install(p2);
  assert.deepEqual(re.errors, []); assert.deepEqual(re.reinstalled, [KEY]);
  assert.deepEqual(await regRow(), { version: '1.1.0', build_hash: D2, status: 'active' });
  assert.deepEqual(await migs(), [`${KEY}/0001_items.sql`, `${KEY}/0002_items_unit.sql`]);

  // ⑦ sao lưu ⇒ khôi phục vào CSDL TẠM (giữ để soi): sổ module, sổ migration và dữ liệu module khớp nguồn; CSDL nguồn không đổi
  const kho = path.join(TMP, 'backups');
  const bk = proc(BACKUP_OP, { op: 'create', dir: kho, keep: 1, prefix: 'h2', lock: null });
  assert.equal(bk.ok, true, JSON.stringify(bk.error));
  assert.equal(bk.data.manifest.rows[`${SCHEMA}.items`], 4);
  const vr = proc(BACKUP_OP, { op: 'verify', file: bk.data.file, adminUrl: base, lock: null, keepDatabase: true });
  assert.equal(vr.ok, true, JSON.stringify(vr.error));
  const u = new URL(url); u.pathname = `/${vr.data.database}`;
  const restored = u.toString();
  try {
    assert.deepEqual((await q(restored, 'SELECT version, build_hash, status FROM module_registry WHERE key = $1', [KEY]))[0], { version: '1.1.0', build_hash: D2, status: 'active' });
    assert.deepEqual(await migs(restored), await migs());
    assert.deepEqual(await items(restored), await items());
  } finally {
    await q(base, `DROP DATABASE IF EXISTS "${vr.data.database}" WITH (FORCE)`);
  }
  assert.equal((await items()).length, 4, 'CSDL nguồn không đổi');
});
