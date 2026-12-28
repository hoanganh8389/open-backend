// [2026-12-28 07:50 PM Johnny Chu - Chu Hoàng Anh] OB-L2-OB05R2 — `bizcity migrate draft` qua tiến trình CLI thật, Postgres thật (CSDL rỗng):
//   còn migration chưa áp ⇒ dừng · CSDL mới ⇒ tệp NNNN_draft_*.sql.draft (bộ chạy migration không nhận) · nháp chưa duyệt ⇒ dừng ·
//   đổi tên .sql + migrate apply ⇒ chạy lại không khác, không tệp · thêm trường ⇒ nháp chỉ ADD COLUMN · bỏ trường ⇒ từ chối, thoát 1, không tệp · --dry-run không ghi.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { appendFileSync, cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { csdlTrong, skip } from '../../platform/test/_csdl.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const BIN = path.join(HERE, '..', 'bin', 'bizcity.mjs');
let app, mig, env;

function cli(args, extra = {}) {
  const r = spawnSync(process.execPath, [BIN, ...args, '--json'], { cwd: app, env: { ...env, ...extra }, encoding: 'utf8', timeout: 120_000 });
  let res = null; try { res = JSON.parse(r.stdout.trim().split('\n').pop()); } catch { res = null; }
  return { status: r.status, res, out: r.stdout, err: r.stderr };
}
const drafts = () => readdirSync(mig).filter((f) => f.endsWith('.sql.draft'));

const ENTITIES = `// test fixture: one Lean collection; OB05R2_VARIANT picks the model
import { defineEntity, field } from '@bizcity/platform/entity/entity';
const v = process.env.OB05R2_VARIANT ?? 'base';
const fields = { name: field.text('Name', { max: 80 }), code: field.code('Code', { max: 20, unique: true }), qty: field.number('Qty', { optional: true }) };
if (v === 'add') fields.note = field.text('Note', { optional: true, max: 500 });
export const entities = [defineEntity({ key: 'ob05r2.item', label: 'Item', class: 'record', storage: { table: 'ob05r2_item' }, lifecycle: 'archive', permissions: { read: 'documents:read', write: 'documents:write' }, fields })];
`;

before(async () => {
  if (skip) return;
  app = mkdtempSync(path.join(HERE, '.tmp-ob05r2-')); // git-ignored; inside packages/cli so @bizcity/* resolve like the fixture app
  cpSync(path.join(HERE, 'fixtures', 'app'), app, { recursive: true, filter: (s) => !s.includes(`${path.sep}data`) });
  writeFileSync(path.join(app, 'entities.mjs'), ENTITIES);
  appendFileSync(path.join(app, 'modules.mjs'), "\nexport { entities } from './entities.mjs';\n");
  mig = path.join(app, 'migrations');
  const url = await csdlTrong('oc_t_ob05r2_cli');
  env = { ...process.env, DATABASE_URL: url, OTEL_SDK_DISABLED: 'true' };
  for (const k of ['DB_SET_ROLE', 'APP_RUNTIME_ROLE', 'BIZCITY_SERVER', 'BIZCITY_API_KEY', 'BIZCITY_TOKEN', 'OB05R2_VARIANT']) delete env[k];
});
after(() => { if (app) rmSync(app, { recursive: true, force: true }); });

test('migrate draft: chưa áp ⇒ dừng; tạo nháp; nháp chờ duyệt ⇒ dừng; áp rồi chạy lại ⇒ không khác', { skip, timeout: 300_000 }, () => {
  const early = cli(['migrate', 'draft']);
  assert.equal(early.status, 1, early.out + early.err);
  assert.equal(early.res.error.code, 'CLI_OPERATION_FAILED'); assert.ok(early.res.error.details.pending.length > 0);
  assert.deepEqual(drafts(), [], 'không ghi gì khi CSDL chưa theo kịp');

  assert.equal(cli(['migrate', 'apply']).status, 0);
  const before = readdirSync(mig).filter((f) => f.endsWith('.sql'));
  const d = cli(['migrate', 'draft']);
  assert.equal(d.status, 0, d.out + d.err);
  assert.equal(d.res.data.changed, true); assert.equal(d.res.data.entities[0].create, true);
  const file = d.res.data.file;
  assert.match(path.basename(file), /^\d{4}_draft_ob05r2_item\.sql\.draft$/);
  assert.ok(Number(path.basename(file).slice(0, 4)) > Math.max(...before.map((f) => Number(f.slice(0, 4)))), 'số kế tiếp của thư mục migration app');
  const text = readFileSync(file, 'utf8');
  assert.match(text, /^-- DRAFT migration/); assert.match(text, /CREATE TABLE IF NOT EXISTS ob05r2_item/); assert.match(text, /FORCE ROW LEVEL SECURITY/);
  assert.deepEqual(cli(['migrate', 'plan']).res.data.pending, [], 'bộ chạy migration không nhận .sql.draft');

  const again = cli(['migrate', 'draft']);
  assert.equal(again.status, 1); assert.match(again.res.error.message, /unreviewed draft/);

  renameSync(file, file.replace(/\.draft$/, ''));
  const ap = cli(['migrate', 'apply']);
  assert.equal(ap.status, 0, ap.out + ap.err); assert.equal(ap.res.data.applied.length, 1);
  const none = cli(['migrate', 'draft']);
  assert.equal(none.status, 0, none.out + none.err);
  assert.deepEqual([none.res.data.changed, none.res.data.file], [false, null]);
  assert.deepEqual(drafts(), []);
  const txt = spawnSync(process.execPath, [BIN, 'migrate', 'draft'], { cwd: app, env, encoding: 'utf8' });
  assert.match(txt.stdout, /no changes: the database matches the entity declarations/);
});

test('migrate draft: thêm trường ⇒ chỉ ADD COLUMN; --dry-run không ghi; bỏ trường ⇒ từ chối, thoát 1, không tệp', { skip, timeout: 300_000 }, () => {
  const dry = cli(['migrate', 'draft', '--dry-run'], { OB05R2_VARIANT: 'add' });
  assert.equal(dry.status, 0, dry.out + dry.err);
  assert.equal(dry.res.data.file, null); assert.deepEqual(drafts(), []);
  assert.match(dry.res.data.sql, /ALTER TABLE ob05r2_item ADD COLUMN IF NOT EXISTS note text CHECK \(length\(note\) <= 500\);/);

  const add = cli(['migrate', 'draft', 'ob05r2.item'], { OB05R2_VARIANT: 'add' });
  assert.equal(add.status, 0, add.out + add.err);
  const text = readFileSync(add.res.data.file, 'utf8');
  const sql = text.split('\n').filter((l) => l && !l.startsWith('--'));
  assert.deepEqual(sql, ['ALTER TABLE ob05r2_item ADD COLUMN IF NOT EXISTS note text CHECK (length(note) <= 500);']);
  renameSync(add.res.data.file, add.res.data.file.replace(/\.draft$/, ''));
  assert.equal(cli(['migrate', 'apply'], { OB05R2_VARIANT: 'add' }).status, 0);

  // mô hình bỏ `note` (biến thể base) ⇒ CSDL còn cột note ⇒ từ chối
  const drop = cli(['migrate', 'draft']);
  assert.equal(drop.status, 1, drop.out + drop.err);
  assert.equal(drop.res.error.code, 'CLI_OPERATION_FAILED');
  assert.deepEqual(drop.res.error.details.refusals.map((r) => [r.kind, r.column]), [['drop-column', 'note']]);
  assert.equal(drop.res.error.details.file, null); assert.deepEqual(drafts(), [], 'không có SQL ⇒ không tệp');

  const bad = cli(['migrate', 'draft', 'khong.co']);
  assert.equal(bad.status, 2); assert.equal(bad.res.error.code, 'CLI_USAGE');
  assert.equal(existsSync(path.join(mig, 'x')), false);
});
