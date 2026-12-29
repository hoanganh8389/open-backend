// [2026-12-29 11:50 AM Johnny Chu - Chu Hoàng Anh] LEAN-07 (chủ duyệt 2026-12-29: B + R1 + S2) — repo khách dựng lại nền của lõi bị bắt theo năm vùng
//   UAR · Entity · Action · View · Trust (kiem-repo-khach ④), và mỗi app có biên nhận dùng lại ghim băm cây (tools/bien-nhan-tai-dung.mjs).
//   Trước bản này: máy chủ Fastify cài thêm + route /api/v1/items tự đăng ký lọt qua kiem-repo-khach (chỉ bắt bản chép nguyên tệp).
//   Định nghĩa từng vùng: docs/uar/10-KIEN-TRUC.md §5.1.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = fileURLToPath(new URL('../../..', import.meta.url));
const url = (f) => path.join(REPO, 'tools', f).replace(/\\/g, '/').replace(/^([A-Za-z]):/, 'file:///$1:');
const { checkCustomerRepo, sourceFiles } = await import(url('kiem-repo-khach.mjs'));
const PKGS = path.join(REPO, 'packages');
const CORE = sourceFiles(PKGS);
const app = () => {
  const d = mkdtempSync(path.join(tmpdir(), 'oc-lean07-'));
  cpSync(path.join(REPO, 'templates', 'extension-app'), d, { recursive: true, filter: (s) => !s.includes('node_modules') });
  return d;
};
const check = (d) => checkCustomerRepo(d, [], { coreFiles: CORE });
const put = (d, name, text) => { mkdirSync(path.dirname(path.join(d, name)), { recursive: true }); writeFileSync(path.join(d, name), text); };

const FASTIFY = `import Fastify from 'fastify';
const app = Fastify();
app.get('/api/v1/items', async () => ({ items: [] }));
await app.listen({ port: 3000 });
`;

test('repo mẫu sạch: không lỗi, biên nhận ghi chỗ dùng lại', () => {
  const d = app();
  try {
    const r = check(d);
    assert.deepEqual(r.errors, []);
    assert.ok(r.stats.reuse.UAR >= 1 && r.stats.reuse.Action >= 1, `dùng lại createServer + defineAction: ${JSON.stringify(r.stats.reuse)}`);
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test('UAR + Action: máy chủ Fastify cài thêm và route tự đăng ký bị bắt, chỉ đúng tệp:dòng', () => {
  const d = app();
  try {
    put(d, 'server.mjs', FASTIFY);
    const e = check(d).errors.join('\n');
    assert.match(e, /server\.mjs:1: \[LEAN-07 UAR\] framework web riêng — dùng createServer của @bizcity\/server/);
    assert.match(e, /server\.mjs:3: \[LEAN-07 Action\] route HTTP trên máy chủ tự dựng — dùng defineAction \+ mountActions/);
    put(d, 'node-server.mjs', "import { createServer } from 'node:http';\ncreateServer((q, s) => s.end('x')).listen(3000);\n");
    assert.match(check(d).errors.join('\n'), /node-server\.mjs:1: \[LEAN-07 UAR\] máy chủ HTTP riêng/);
  } finally { rmSync(d, { recursive: true, force: true }); }
});

// [2026-12-29 03:20 PM Johnny Chu - Chu Hoàng Anh] LEAN-07b — quyết định (b) của chủ dự án 2026-12-29: cùng route /api/v1/items trong extend của createServer là dùng lõi
test('Action: cùng route trong extend của createServer KHÔNG bị bắt; trên Fastify / express tự dựng thì bị bắt', () => {
  const d = app();
  try {
    put(d, 'server.mjs', `import { createServer } from '@bizcity/server';
const mountExtra = (app) => { app.get('/web/page', async () => 'ok'); };
const server = await createServer({
  extend: (app) => { app.get('/api/v1/items', async () => ({ items: [] })); mountExtra(app); },
});
await server.start({ port: 3000 });
`);
    assert.deepEqual(check(d).errors, [], 'route trong extend = dùng lõi');
    put(d, 'router.mjs', "const r = express.Router();\nr.post('/api/v1/items', (q, s) => s.end());\n");
    assert.match(check(d).errors.join('\n'), /router\.mjs:2: \[LEAN-07 Action\]/);
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test('vẫn bắt bản chép tệp lõi (①) cùng với ④', () => {
  const d = app();
  try {
    writeFileSync(path.join(d, 'actions-copy.ts'), readFileSync(path.join(PKGS, 'platform', 'src', 'core', 'actions.ts')));
    put(d, 'server.mjs', FASTIFY);
    const e = check(d).errors.join('\n');
    assert.match(e, /actions-copy\.ts: trùng băm với lõi/);
    assert.match(e, /\[LEAN-07 UAR\]/);
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test('Entity: ghi SQL thẳng vào bảng của defineEntity ngoài đường action bị bắt; trong handler action thì không', () => {
  const d = app();
  try {
    put(d, 'shop.mjs', "import { defineEntity } from '@bizcity/platform/entity';\nexport const Spec = defineEntity({ key: 'shop.spec', storage: { table: 'shop_spec' } });\n");
    put(d, 'seed.mjs', "export const seed = (c) => c.query(`INSERT INTO shop_spec (tenant_id, ten) VALUES ($1, 'a')`);\n");
    put(d, 'act.mjs', "import { defineAction } from '@bizcity/platform/core/actions';\nexport const a = defineAction({ id: 'shop.x', async handler(ctx) {\n  await sql`UPDATE shop_spec SET ten = 'b' WHERE id = 1`.execute(ctx.data.tx);\n} });\n");
    const r = check(d);
    const e = r.errors.join('\n');
    assert.match(e, /seed\.mjs:1: \[LEAN-07 Entity\] SQL INSERT INTO trực tiếp trên bảng thực thể shop_spec/);
    assert.doesNotMatch(e, /act\.mjs/, 'trong handler của defineAction: việc nghiệp vụ, không phải CRUD dựng lại');
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test('View: bộ vẽ bảng / biểu mẫu riêng từ siêu dữ liệu trường bị bắt; dùng ScreenRenderer thì không', () => {
  const d = app();
  try {
    put(d, 'web/list.mjs', "export const List = ({ meta, rows }) => h('table', null, rows.map((r) => h('tr', null, meta.fields.map((f) => h('td', null, r[f.key])))));\n");
    put(d, 'web/ok.mjs', "import { ScreenRenderer } from '@bizcity/web-shell';\nexport const L = ({ meta }) => h('table', null, meta.fields.map((f) => f.key));\n");
    const e = check(d).errors.join('\n');
    assert.match(e, /web\/list\.mjs:1: \[LEAN-07 View\] bộ vẽ danh sách \/ biểu mẫu riêng từ siêu dữ liệu — dùng defineScreen \+ ScreenRenderer/);
    assert.doesNotMatch(e, /web\/ok\.mjs/);
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test('Trust: bảng audit riêng và định dạng biên nhận riêng bị bắt; bizcity_verification_run@1 thì không', () => {
  const d = app();
  try {
    put(d, 'migrations/0300_shop_audit.sql', 'CREATE TABLE IF NOT EXISTS shop_audit_log (id bigint PRIMARY KEY, what text);\n');
    put(d, 'proof.mjs', "export const a = { schema: 'shop_verification_run@1' };\nexport const b = { schema: 'bizcity_verification_run@1' };\n");
    const e = check(d).errors.join('\n');
    assert.match(e, /0300_shop_audit\.sql:1: \[LEAN-07 Trust\] bảng audit \/ evidence riêng/);
    assert.match(e, /proof\.mjs:1: \[LEAN-07 Trust\] định dạng biên nhận riêng shop_verification_run@1/);
    assert.doesNotMatch(e, /proof\.mjs:2/);
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test('tệp test / vendor không tính (Fastify trong test là khung thử, không phải máy chủ của app)', () => {
  const d = app();
  try {
    put(d, 'test/server.test.mjs', FASTIFY);
    put(d, 'tools/fake.mjs', `import { test } from 'node:test';\n${FASTIFY}`);
    put(d, 'vendor/x.mjs', FASTIFY);
    assert.deepEqual(check(d).errors, []);
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test('biên nhận: mọi app trong repo có biên nhận đúng nội dung; app ngoài ghim commit + băm cây', async () => {
  const { checkReceipts } = await import(url('bien-nhan-tai-dung.mjs'));
  const r = checkReceipts({ root: REPO, coreFiles: CORE });
  assert.ok(r.rows.length >= 15, `templates/* + examples/*: ${r.rows.length}`);
  assert.deepEqual(r.rows.filter((x) => !x.ok).map((x) => `${x.app}: ${x.why.join('; ')}`), []);
  assert.deepEqual(r.stale, [], 'sổ nợ không có dòng đã hết');
  assert.ok(r.external.length >= 1 && r.external.every((x) => x.ok), 'ít nhất một app kết nối ghim tại commit');
  const kiot = path.join(REPO, 'docs', 'receipts', 'tai-dung', 'external', 'open-kiot@4960488c.json');
  assert.ok(existsSync(kiot));
  const rc = JSON.parse(readFileSync(kiot, 'utf8'));
  assert.equal(rc.source.commit, '4960488ccbedeefeabf9a6fff4e23bf24274a112');
  assert.match(rc.source.tree.sha256, /^[0-9a-f]{64}$/);
});

test('biên nhận: đổi một tệp của app ⇒ biên nhận cũ; phát hiện mới ngoài sổ nợ ⇒ KHÔNG ĐẠT', async () => {
  const { buildReceipt, checkReceipts } = await import(url('bien-nhan-tai-dung.mjs'));
  const root = mkdtempSync(path.join(tmpdir(), 'oc-lean07-root-'));
  try {
    cpSync(path.join(REPO, 'templates', 'extension-app'), path.join(root, 'templates', 'one'), { recursive: true, filter: (s) => !s.includes('node_modules') });
    mkdirSync(path.join(root, 'docs', 'receipts', 'tai-dung'), { recursive: true });
    const rc = buildReceipt({ app: 'templates/one', dir: path.join(root, 'templates', 'one'), coreFiles: CORE, source: { repo: 'hoanganh8389/open-backend', path: 'templates/one', commit: null } });
    writeFileSync(path.join(root, 'docs', 'receipts', 'tai-dung', 'templates--one.json'), JSON.stringify(rc));
    assert.ok(checkReceipts({ root, coreFiles: CORE }).rows[0].ok);
    put(path.join(root, 'templates', 'one'), 'server.mjs', FASTIFY);
    const why = checkReceipts({ root, coreFiles: CORE }).rows[0].why.join('\n');
    assert.match(why, /biên nhận cũ: băm cây/);
    assert.match(why, /phát hiện mới ngoài sổ nợ: server\.mjs:1 \[UAR\]/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
