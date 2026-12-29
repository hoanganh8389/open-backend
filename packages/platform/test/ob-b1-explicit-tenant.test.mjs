// [2026-12-29 12:12 AM Johnny Chu - Chu Hoàng Anh] OB-B1 — hàm nhận đơn vị TƯỜNG MINH, gọi NGOÀI yêu cầu (CLI, script, app khác) dưới vai KHÔNG superuser:
//   RLS đóng khi thiếu đơn vị (0039) ⇒ trước bản sửa đọc rỗng và KẾT LUẬN SAI im lặng (chẩn đoán 'empty' thay vì 'warn', cài đặt / chính sách rơi về mặc định,
//   không thấy đề xuất / cấu hình / xác nhận thư viện, dòng niêm phong rỗng, dọn phiên xoá 0 dòng) hoặc lỗi RLS (sendNotification). Sau: gắn đơn vị đã cho.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import pg from 'pg';
import { csdlMoi, themDonVi, skip } from './_csdl.mjs';

const root = mkdtempSync(path.join(tmpdir(), 'ob-b1-explicit-'));
mkdirSync(path.join(root, 'docs/contracts'), { recursive: true });
writeFileSync(path.join(root, 'docs/contracts/bizcity-settings.registry.json'), JSON.stringify({
  settings: [{ key: 'bizcity.thu.obb1', owner: 'thu', scopes: ['tenant'], storage: 'setting_values', class: 'B', valueType: 'integer', default: '1' }],
}));
process.env.BIZCITY_APP_ROOT = root;
process.env.DB_SET_ROLE = 'oc_app'; // superuser vượt RLS: thiếu dòng này test không đo gì
const url = await csdlMoi('oc_t_ob_b1_explicit');
const { db } = url ? await import('../dist/db/client.js') : {};
after(() => db?.destroy());

let t, admin;
const q = (s, v) => admin.query(s, v);
const tx = (fn) => db.transaction().execute(fn);
if (url) {
  t = String(await themDonVi(url, 'obb1-x'));
  await themDonVi(url, 'obb1-y'); // đơn vị thứ hai: gắn sai đơn vị cũng phải lộ
  admin = new pg.Client({ connectionString: url }); await admin.connect();
  assert.equal((await q('SELECT rolsuper OR rolbypassrls AS p FROM pg_roles WHERE rolname = $1', ['oc_app'])).rows[0].p, false);
}
after(() => admin?.end());

test('runDiagnostics ngoài yêu cầu, đơn vị có dòng sai ⇒ warn kèm chỗ sai (không phải empty)', { skip }, async () => {
  const D = await import('../dist/system/diagnostics.js');
  await q("INSERT INTO notifications (tenant_id, source, title, audience_permission) VALUES ($1, 'obb1', 'sai', 'obb1:doc')", [t]);
  D.registerDiagnostics([{ code: 'OBB1_DIAG', layer: 'L1', level: 'warn', title: 'Dòng sai thử', fix: 'x', scoped: false, closeRef: 'none',
    remedy: { steps: ['x'], screen: '/x', role: 'owner', recheck: 'OBB1_DIAG' },
    async run(trx, scope) {
      const { sql } = await import('kysely');
      const r = (await sql`SELECT count(*)::int AS n FROM notifications WHERE tenant_id = ${scope.tenantId}`.execute(trx)).rows[0].n;
      const bad = (await sql`SELECT id::text AS id FROM notifications WHERE tenant_id = ${scope.tenantId} AND title = 'sai'`.execute(trx)).rows.map((x) => x.id);
      return { examined: r, count: bad.length, sample: bad };
    } }]);
  const c = (await D.runDiagnostics({ tenantId: t }, { layer: 'L1', codes: ['OBB1_DIAG'] })).checks[0];
  assert.equal(c.level, 'warn', JSON.stringify(c));
  assert.equal(c.count, 1);
  // [2026-12-29 12:24 AM Johnny Chu - Chu Hoàng Anh] OB-B1 — opts.db là kết nối RIÊNG (một kết nối, vai oc_app): gắn đơn vị tới được nó, và chỉ cục bộ giao dịch — câu sau trên CÙNG kết nối, ngoài giao dịch, không thấy đơn vị
  const { Kysely, PostgresDialect, sql } = await import('kysely');
  const pool = new pg.Pool({ connectionString: url, max: 1 });
  pool.on('connect', (cl) => cl.query('SET ROLE oc_app'));
  const own = new Kysely({ dialect: new PostgresDialect({ pool }) });
  try {
    const pid = (await sql`SELECT pg_backend_pid() AS p`.execute(own)).rows[0].p;
    const c2 = (await D.runDiagnostics({ tenantId: t }, { layer: 'L1', codes: ['OBB1_DIAG'], db: own })).checks[0];
    assert.equal(c2.level, 'warn', JSON.stringify(c2));
    const after = (await sql`SELECT pg_backend_pid() AS p, current_user AS u, coalesce(current_setting('bizcity.tenant_id', true), '') AS tid`.execute(own)).rows[0];
    assert.deepEqual(after, { p: pid, u: 'oc_app', tid: '' }, 'cùng kết nối, đơn vị không rò ra ngoài giao dịch');
  } finally { await own.destroy(); }
});

test('sendNotification ngoài yêu cầu ⇒ ghi được dòng của đơn vị đã cho', { skip }, async () => {
  const { sendNotification } = await import('../dist/core/notify.js');
  const id = await tx((trx) => sendNotification(trx, t, 'obb1', { title: 'Chào', to: { permission: 'obb1:doc' } }));
  assert.ok(id);
  assert.equal((await q('SELECT tenant_id::text AS t FROM notifications WHERE id = $1', [id])).rows[0].t, t);
});

test('getSetting ngoài yêu cầu ⇒ giá trị đã lưu, không rơi về mặc định', { skip }, async () => {
  const S = await import('../dist/core/settings.js');
  await q("INSERT INTO setting_values (tenant_id, key, scope_type, scope_id, value, version, valid_from, created_by) VALUES ($1, 'bizcity.thu.obb1', 'tenant', '', '7'::jsonb, 1, '2000-01-01', 'test')", [t]);
  const r = await tx((trx) => S.getSetting(trx, t, 'bizcity.thu.obb1'));
  assert.equal(r.value, 7, JSON.stringify(r));
});

test('resolvePolicy ngoài yêu cầu ⇒ bản đã đăng ký, không undefined', { skip }, async () => {
  const P = await import('../dist/core/policies.js');
  await q("INSERT INTO policy_registry (tenant_id, policy_key, policy_id, version, owner_module, rule_contract, store, content, content_hash, published_by) VALUES ($1, 'obb1', 'obb1:p:thu', 1, 'obb1', 'obb1.p@1', 'inline', '{}'::jsonb, repeat('a', 64), 'test')", [t]);
  const r = await tx((trx) => P.resolvePolicy(trx, t, 'obb1:p:thu', '2026-12-01'));
  assert.equal(r?.version, 1, JSON.stringify(r));
});

test('thư viện ngoài yêu cầu (db gốc): đề xuất, cấu hình, xác nhận thấy dòng của đơn vị', { skip }, async () => {
  const Pr = await import('../dist/core/libraries/proposals.js');
  const Ls = await import('../dist/core/libraries/settings.js');
  const At = await import('../dist/core/libraries/attest.js');
  await q("INSERT INTO library_change_requests (tenant_id, library_id, kind, content, created_by) VALUES ($1, 'obb1.lib', 'them-muc', 'thêm mục thử', 'test')", [t]);
  await q("INSERT INTO library_settings (tenant_id, library_id, version, config, reason, created_by) VALUES ($1, 'obb1.lib', 1, '{}'::jsonb, 'thử cấu hình', 'test')", [t]);
  await q("INSERT INTO audit_logs (tenant_id, actor, actor_kind, action, object_type, object_id, result_ok, after_data) VALUES ($1, 'user:1', 'user', $2, $3, 'obb1.lib:A', true, $4::jsonb)", [t, At.ATTEST_ACTION, At.ATTEST_OBJECT, JSON.stringify({ notes: { attest: { libraryId: 'obb1.lib', code: 'A', version: '1', itemHash: 'x', attested: true } } })]);
  assert.equal((await Pr.listProposals(db, t, { libraryId: 'obb1.lib' })).length, 1);
  assert.equal((await Ls.currentLibraryConfig(db, t, 'obb1.lib'))?.version, 1);
  assert.equal((await Ls.tenantLibraryConfigs(db, t)).size, 1);
  assert.equal((await At.libraryAttestations(db, t, { id: 'obb1.lib', items: [] })).length, 1);
});

test('readSealRows ngoài yêu cầu ⇒ đủ dòng bằng chứng của khoảng (niêm phong không ghi ngày rỗng)', { skip }, async () => {
  const E = await import('../dist/core/evidence-export.js');
  await q("INSERT INTO audit_logs (tenant_id, actor, actor_kind, action, object_type, result_ok) VALUES ($1, 'user:1', 'user', 'obb1.seal', 'thu', true)", [t]);
  const seq = (await q('SELECT max(chain_seq)::int AS s FROM audit_logs WHERE tenant_id = $1', [t])).rows[0].s;
  assert.ok(seq >= 1, 'có dòng chuỗi');
  const rows = await tx((trx) => E.readSealRows(trx, t, 0, seq));
  assert.equal(rows.length, seq);
});

test('pruneAuth ngoài yêu cầu ⇒ xoá phiên đã hết hạn quá 30 ngày của đơn vị', { skip }, async () => {
  const A = await import('../dist/core/auth-actions.js');
  await q("INSERT INTO users (id, tenant_id, email, full_name, password_hash, role) VALUES (9001, $1, 'p@obb1.vn', 'P', 'x', 'owner')", [t]);
  await q("INSERT INTO user_sessions (tenant_id, user_id, refresh_hash, family_id, expires_at) VALUES ($1, 9001, repeat('b', 64), gen_random_uuid(), now() - interval '31 days')", [t]);
  const r = await tx((trx) => A.pruneAuth(trx, t));
  assert.equal(r.sessions, 1, JSON.stringify(r));
});
