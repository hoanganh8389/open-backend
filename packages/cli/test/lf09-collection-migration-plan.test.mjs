// [2026-12-29 09:43 PM Johnny Chu - Chu Hoàng Anh] LF-09 (OB-L1, lát "safe migration plan") — một collection đi từ khai báo tới đọc được, chỉ bằng công cụ có sẵn:
//   `bizcity migrate draft` (đọc schema bằng kết nối chủ bảng chỉ đọc, L-265 / L-268) ⇒ .sql.draft có bảng mới + RLS (ENABLE / FORCE / tenant_isolation);
//   `migrate plan` không nhận nháp tới khi người duyệt đổi tên; `migrate apply` (APP_RUNTIME_ROLE=oc_app) ⇒ vai chạy có DML qua quyền mặc định.
//   Đổi không an toàn: bỏ trường ⇒ nháp từ chối (drop-column, rename trông như nhau), không ghi tệp; tệp DROP COLUMN viết tay ⇒ plan "refused",
//   apply --dry-run / apply dừng MIGRATION_DESTRUCTIVE_UNREVIEWED, không áp gì; có dấu `bizcity:destructive-reviewed` ⇒ "reviewed", apply chạy.
//   Sau apply: createServer dưới oc_app, REST = MCP = SDK cho cùng người gọi, đơn vị khác ⇒ NOT_FOUND ở cả ba. CLI là tiến trình thật, Postgres thật (CSDL rỗng).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { appendFileSync, cpSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import pg from 'pg';
import { csdlTrong, skip } from '../../platform/test/_csdl.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const BIN = path.join(HERE, '..', 'bin', 'bizcity.mjs');
let app, mig, env, url;

function cli(args, extra = {}) {
  const r = spawnSync(process.execPath, [BIN, ...args, '--json'], { cwd: app, env: { ...env, ...extra }, encoding: 'utf8', timeout: 120_000 });
  let res = null; try { res = JSON.parse(r.stdout.trim().split('\n').pop()); } catch { res = null; }
  return { status: r.status, res, out: r.stdout, err: r.stderr };
}
const drafts = () => readdirSync(mig).filter((f) => f.endsWith('.sql.draft'));
const q = async (sql, params = []) => { const c = new pg.Client({ connectionString: url }); await c.connect(); try { return (await c.query(sql, params)).rows; } finally { await c.end(); } };

const ENTITIES = `// test fixture: one Lean collection; LF09_VARIANT=drop removes the field "note"
import { defineCollection, field } from '@bizcity/platform/entity/entity';
const fields = { title: { ...field.text('Title', { max: 120 }), search: true }, note: field.text('Note', { optional: true, max: 500 }) };
if (process.env.LF09_VARIANT === 'drop') delete fields.note;
if (process.env.LF09_VARIANT === 'rename') { delete fields.note; fields.ghi_chu = field.text('Ghi chú', { optional: true, max: 500 }); }
export const entities = [defineCollection({ key: 'lf9m.phieu', label: 'Phiếu', class: 'record', storage: { table: 'lf9m_phieu' }, lifecycle: 'archive',
  fields, access: { list: 'documents:read', view: 'documents:read', create: 'documents:write', update: 'documents:write', delete: 'documents:write' } })];
`;

before(async () => {
  if (skip) return;
  app = mkdtempSync(path.join(HERE, '.tmp-lf09mp-')); // git-ignored; inside packages/cli so @bizcity/* resolve like the fixture app
  cpSync(path.join(HERE, 'fixtures', 'app'), app, { recursive: true, filter: (s) => !s.includes(`${path.sep}data`) });
  writeFileSync(path.join(app, 'entities.mjs'), ENTITIES);
  appendFileSync(path.join(app, 'modules.mjs'), "\nexport { entities } from './entities.mjs';\n");
  mig = path.join(app, 'migrations');
  url = await csdlTrong('oc_t_lf09_migplan');
  env = { ...process.env, DATABASE_URL: url, APP_RUNTIME_ROLE: 'oc_app', OTEL_SDK_DISABLED: 'true' };
  for (const k of ['DB_SET_ROLE', 'BIZCITY_SERVER', 'BIZCITY_API_KEY', 'BIZCITY_TOKEN', 'LF09_VARIANT']) delete env[k];
});
after(() => { if (app) rmSync(app, { recursive: true, force: true }); });

let draftFile;
test('draft ⇒ bảng mới + RLS; plan không nhận nháp tới khi đổi tên; apply ⇒ bảng có RLS, vai chạy oc_app có DML', { skip, timeout: 300_000 }, async () => {
  assert.equal(cli(['migrate', 'apply']).status, 0, 'lõi + app theo kịp trước khi nháp');
  const d = cli(['migrate', 'draft']);
  assert.equal(d.status, 0, d.out + d.err);
  assert.equal(d.res.data.entities.find((e) => e.entity === 'lf9m.phieu').create, true);
  draftFile = d.res.data.file;
  const text = readFileSync(draftFile, 'utf8');
  for (const re of [/CREATE TABLE IF NOT EXISTS lf9m_phieu \(/, /tenant_id bigint NOT NULL REFERENCES tenants\(id\)/, /ALTER TABLE lf9m_phieu ENABLE ROW LEVEL SECURITY;/,
    /ALTER TABLE lf9m_phieu FORCE ROW LEVEL SECURITY;/, /CREATE POLICY tenant_isolation ON lf9m_phieu USING \(bizcity_tenant_visible\(tenant_id\)\)/]) assert.match(text, re);
  assert.doesNotMatch(text, /^(?!--).*\bDROP\s+(TABLE|COLUMN)\b/m, 'nháp không có lệnh xoá dữ liệu');

  const p0 = cli(['migrate', 'plan']);
  assert.deepEqual([p0.status, p0.res.data.pending], [0, []], 'bộ chạy không nhận .sql.draft');
  const live = draftFile.replace(/\.draft$/, '');
  renameSync(draftFile, live);
  const p1 = cli(['migrate', 'plan']);
  assert.equal(p1.status, 0);
  assert.deepEqual(p1.res.data.pending.map((f) => path.basename(f)), [path.basename(live)], 'plan liệt kê đúng tệp của bảng mới');
  assert.deepEqual(p1.res.data.destructive ?? [], [], 'không có lệnh xoá dữ liệu');
  assert.equal(p1.res.data.wouldRefuse ?? false, false);
  const dry = cli(['migrate', 'apply', '--dry-run']);
  assert.equal(dry.status, 0, dry.out + dry.err);
  assert.deepEqual(await q("SELECT to_regclass('public.lf9m_phieu') AS t"), [{ t: null }], '--dry-run không tạo bảng');

  const ap = cli(['migrate', 'apply']);
  assert.equal(ap.status, 0, ap.out + ap.err);
  assert.equal(ap.res.data.applied.length, 1);
  const [t] = await q("SELECT c.relrowsecurity AS rls, c.relforcerowsecurity AS force FROM pg_class c WHERE c.relname = 'lf9m_phieu'");
  assert.deepEqual(t, { rls: true, force: true });
  assert.equal((await q("SELECT count(*)::int AS n FROM pg_policies WHERE tablename = 'lf9m_phieu' AND policyname = 'tenant_isolation'"))[0].n, 1);
  const [g] = await q("SELECT has_table_privilege('oc_app', 'lf9m_phieu', 'SELECT') AS s, has_table_privilege('oc_app', 'lf9m_phieu', 'INSERT') AS i, has_table_privilege('oc_app', 'lf9m_phieu', 'TRUNCATE') AS tr");
  assert.deepEqual(g, { s: true, i: true, tr: false }, 'vai chạy có DML qua quyền mặc định, không có TRUNCATE');
  assert.equal(cli(['migrate', 'draft']).res.data.changed, false, 'chạy lại không khác');
});

test('đổi tên trường: nháp từ chối bỏ cột cũ (không phân biệt rename với bỏ + thêm), gợi ý RENAME COLUMN viết tay, thoát 1; chỉ phần cộng thêm vào nháp', { skip, timeout: 300_000 }, () => {
  const r = cli(['migrate', 'draft'], { LF09_VARIANT: 'rename' });
  assert.equal(r.status, 1, r.out + r.err);
  assert.equal(r.res.error.code, 'CLI_OPERATION_FAILED');
  assert.deepEqual(r.res.error.details.refusals.map((x) => [x.kind, x.column]), [['drop-column', 'note']]);
  assert.match(r.res.error.details.refusals[0].reason, /renamed to ghi_chu, write ALTER TABLE … RENAME COLUMN by hand/);
  // phần cộng thêm (ADD COLUMN ghi_chu) vẫn thành nháp chờ duyệt; lần từ chối nằm ở đầu tệp, không thành SQL
  const [d] = drafts();
  const text = readFileSync(path.join(mig, d), 'utf8');
  assert.match(text, /-- REFUSED \(do by hand if intended\):\n--   lf9m_phieu\.note \[drop-column\]/);
  assert.match(text, /^ALTER TABLE lf9m_phieu ADD COLUMN IF NOT EXISTS ghi_chu text/m);
  assert.doesNotMatch(text, /^(?!--).*\b(DROP|RENAME)\b/m, 'không lệnh xoá / đổi tên nào thành SQL');
  rmSync(path.join(mig, d)); // người duyệt bỏ nháp này (không đổi tên trường)
});

test('đổi không an toàn: nháp từ chối bỏ trường; DROP COLUMN viết tay ⇒ refused tới khi có dấu duyệt, rồi reviewed và apply chạy', { skip, timeout: 300_000 }, async () => {
  const drop = cli(['migrate', 'draft'], { LF09_VARIANT: 'drop' });
  assert.equal(drop.status, 1, drop.out + drop.err);
  assert.deepEqual(drop.res.error.details.refusals.map((r) => [r.kind, r.column]), [['drop-column', 'note']]);
  assert.deepEqual(drafts(), [], 'không SQL ⇒ không tệp');

  const nums = readdirSync(mig).filter((f) => /^\d{4}_.*\.sql$/.test(f)).map((f) => Number(f.slice(0, 4)));
  const file = path.join(mig, `${String(Math.max(...nums) + 1).padStart(4, '0')}_lf9m_bo_note.sql`);
  writeFileSync(file, 'ALTER TABLE lf9m_phieu DROP COLUMN note;\n');
  const p = cli(['migrate', 'plan'], { LF09_VARIANT: 'drop' });
  assert.equal(p.status, 0, 'plan luôn thoát 0');
  assert.deepEqual(p.res.data.destructive.map((f) => [path.basename(f.file), f.verdict, f.statements.map((s) => s.kind)]), [[path.basename(file), 'refused', ['DROP COLUMN']]]);
  assert.equal(p.res.data.wouldRefuse, true);
  const txt = spawnSync(process.execPath, [BIN, 'migrate', 'plan'], { cwd: app, env, encoding: 'utf8' }).stdout;
  assert.match(txt, /refused\s+\S*lf9m_bo_note\.sql:1\s+DROP COLUMN/);
  for (const args of [['migrate', 'apply', '--dry-run'], ['migrate', 'apply']]) {
    const r = cli(args, { LF09_VARIANT: 'drop' });
    assert.equal(r.status, 1, `${args.join(' ')}: ${r.out}${r.err}`);
    assert.equal(r.res.error.code, 'MIGRATION_DESTRUCTIVE_UNREVIEWED');
  }
  assert.equal((await q("SELECT count(*)::int AS n FROM information_schema.columns WHERE table_name = 'lf9m_phieu' AND column_name = 'note'"))[0].n, 1, 'không áp gì');

  writeFileSync(file, '-- bizcity:destructive-reviewed note bỏ khỏi mô hình lf9m.phieu; cột rỗng trên bản thử, không cần sao lưu\nALTER TABLE lf9m_phieu DROP COLUMN note;\n');
  const p2 = cli(['migrate', 'plan'], { LF09_VARIANT: 'drop' });
  assert.deepEqual(p2.res.data.destructive.map((f) => f.verdict), ['reviewed']);
  assert.match(p2.res.data.destructive[0].reason, /note bỏ khỏi mô hình/);
  assert.equal(p2.res.data.wouldRefuse, false);
  const ap = cli(['migrate', 'apply'], { LF09_VARIANT: 'drop' });
  assert.equal(ap.status, 0, ap.out + ap.err);
  assert.equal((await q("SELECT count(*)::int AS n FROM information_schema.columns WHERE table_name = 'lf9m_phieu' AND column_name = 'note'"))[0].n, 0);
  assert.equal(cli(['migrate', 'draft'], { LF09_VARIANT: 'drop' }).res.data.changed, false, 'mô hình và CSDL khớp lại');
});

test('sau apply: createServer dưới oc_app — REST = MCP = SDK cho cùng người gọi; đơn vị khác ⇒ NOT_FOUND ở cả ba', { skip, timeout: 300_000 }, async () => {
  const [t1, t2] = [9101, 9102];
  for (const t of [t1, t2]) await q('INSERT INTO tenants (id, code, name) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [t, `lf9m-${t}`, `Đơn vị ${t}`]);
  const rows = await q("INSERT INTO lf9m_phieu (tenant_id, title, created_by) VALUES ($1, 'Phiếu A1', 'user:1'), ($1, 'Phiếu A2', 'user:1'), ($2, 'Phiếu B1', 'user:2') RETURNING id, tenant_id", [t1, t2]);
  const ids = { a1: String(rows[0].id), a2: String(rows[1].id), b1: String(rows[2].id) };

  process.env.LF09_VARIANT = 'drop';
  process.env.DATABASE_URL = url; process.env.DB_SET_ROLE = 'oc_app'; process.env.OTEL_SDK_DISABLED = 'true';
  const dist = (rel) => pathToFileURL(path.join(HERE, '..', '..', rel)).href;
  const { entities } = await import(pathToFileURL(path.join(app, 'entities.mjs')).href);
  const { createServer } = await import(dist('server/dist/index.js'));
  const { registerApiKeyResolver } = await import(dist('platform/dist/core/auth.js'));
  const { mountMcpRoutes } = await import(dist('platform/dist/core/mcp.js'));
  const { createClient, ApiError } = await import(dist('web-shell/dist/api-client.js'));
  const perms = ['documents:read', 'documents:write'];
  const KEYS = { a: 'lf9m_khoa_a_0001', b: 'lf9m_khoa_b_0001' };
  const who = { [KEYS.a]: { tenantId: String(t1), actor: 'user:1', kind: 'user', role: 'staff', permissions: new Set(perms) }, [KEYS.b]: { tenantId: String(t2), actor: 'user:2', kind: 'user', role: 'staff', permissions: new Set(perms) } };
  registerApiKeyResolver({ prefix: 'lf9m_', async resolve(_req, k) { return who[k] ?? null; } });
  const s = await createServer({ profile: 'dev', tracing: false, openapi: true, actions: entities.flatMap((e) => Object.values(e.actions)), extend: async (a) => { await mountMcpRoutes(a); } });
  try {
    await s.start({ port: 0 });
    const base = `http://127.0.0.1:${s.app.server.address().port}`;
    const rest = async (k, u) => { const r = await fetch(`${base}${u}`, { headers: { 'x-api-key': KEYS[k] } }); return { status: r.status, body: await r.json() }; };
    let n = 0;
    const mcp = async (k, name, args) => (await (await fetch(`${base}/mcp`, { method: 'POST', headers: { 'x-api-key': KEYS[k], 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: ++n, method: 'tools/call', params: { name, arguments: args } }) })).json()).result.structuredContent;
    const sdk = { a: createClient({ base, apiKey: KEYS.a }), b: createClient({ base, apiKey: KEYS.b }) };
    const sorted = (xs) => xs.map((r) => String(r.id)).sort();
    for (const [k, want] of [['a', [ids.a1, ids.a2]], ['b', [ids.b1]]]) {
      const r = await rest(k, '/api/v1/lf9m/phieu?count=exact');
      assert.equal(r.status, 200, JSON.stringify(r.body));
      const m = await mcp(k, 'lf9m.phieu.list', { count: 'exact' });
      const sd = await sdk[k].list('lf9m.phieu.list', { count: 'exact' });
      assert.deepEqual([sorted(r.body.data.data), sorted(m.data.data), sorted(sd.items)], [want.sort(), want.sort(), want.sort()], `${k}: REST = MCP = SDK`);
      assert.deepEqual([r.body.data.meta.total, m.data.meta.total, sd.total], [want.length, want.length, want.length]);
      assert.equal('note' in sd.items[0], false, 'cột đã bỏ không còn');
    }
    // đơn vị B đọc dòng của A ⇒ NOT_FOUND ở cả ba
    assert.equal((await rest('b', `/api/v1/lf9m/phieu/${ids.a1}`)).body.error.code, 'NOT_FOUND');
    assert.equal((await mcp('b', 'lf9m.phieu.get', { id: ids.a1 })).code, 'NOT_FOUND');
    await assert.rejects(sdk.b.call('lf9m.phieu.get', { id: ids.a1 }), (e) => e instanceof ApiError && e.code === 'NOT_FOUND');
    const own = await sdk.a.call('lf9m.phieu.get', { id: ids.a1 });
    assert.equal(own.title, 'Phiếu A1');
  } finally { await s.close(); }
});
