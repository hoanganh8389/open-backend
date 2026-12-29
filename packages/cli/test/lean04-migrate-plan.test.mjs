// [2026-12-29 12:02 PM Johnny Chu - Chu Hoàng Anh] OB-L3 LEAN-04 — `bizcity migrate plan` / `migrate apply --dry-run` qua tiến trình CLI thật, Postgres thật (CSDL rỗng):
//   tệp chưa áp có lệnh xoá dữ liệu ⇒ plan liệt kê tệp:dòng, loại, lệnh và phán quyết refused / reviewed / legacy (cùng phép xét với bộ chạy) · --dry-run mà apply
//   sẽ dừng ⇒ MIGRATION_DESTRUCTIVE_UNREVIEWED, mã thoát 1, kèm danh sách, không áp gì · thêm dấu duyệt ⇒ reviewed + lý do, dry-run đạt, apply áp được.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { csdlTrong, skip } from '../../platform/test/_csdl.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const BIN = path.join(HERE, '..', 'bin', 'bizcity.mjs');
let app, env;
function cli(args, { json = true } = {}) {
  const r = spawnSync(process.execPath, [BIN, ...args, ...(json ? ['--json'] : [])], { cwd: app, env, encoding: 'utf8', timeout: 120_000 });
  let res = null; if (json) { try { res = JSON.parse(r.stdout.trim().split('\n').pop()); } catch { res = null; } }
  return { status: r.status, res, out: r.stdout, err: r.stderr };
}
const XOA = 'ALTER TABLE cli_fixture_notes ADD COLUMN IF NOT EXISTS old_note text;\nALTER TABLE cli_fixture_notes DROP COLUMN IF EXISTS old_note;\nDROP TABLE IF EXISTS cli_fixture_scratch;\n';

before(async () => {
  if (skip) return;
  app = mkdtempSync(path.join(HERE, '.tmp-lean04-')); // git-ignored; trong packages/cli để @bizcity/* phân giải như app mẫu
  cpSync(path.join(HERE, 'fixtures', 'app'), app, { recursive: true, filter: (s) => !s.includes(`${path.sep}data`) });
  writeFileSync(path.join(app, 'migrations', '0101_xoa_du_lieu.sql'), XOA);
  const url = await csdlTrong('oc_t_lean04_cli');
  env = { ...process.env, DATABASE_URL: url, OTEL_SDK_DISABLED: 'true' };
  for (const k of ['DB_SET_ROLE', 'APP_RUNTIME_ROLE', 'BIZCITY_SERVER', 'BIZCITY_API_KEY', 'BIZCITY_TOKEN']) delete env[k];
});
after(() => { if (app) rmSync(app, { recursive: true, force: true }); });

test('migrate plan / apply --dry-run: lệnh xoá dữ liệu chưa duyệt ⇒ liệt kê refused; dry-run dừng như apply thật; có dấu ⇒ reviewed và áp được', { skip, timeout: 300_000 }, () => {
  const plan = cli(['migrate', 'plan']);
  assert.equal(plan.status, 0, plan.out + plan.err);
  assert.ok(plan.res.data.pending.includes('0101_xoa_du_lieu.sql'));
  assert.equal(plan.res.data.wouldRefuse, true);
  assert.deepEqual(plan.res.data.destructive.map((f) => [f.file, f.source, f.verdict, f.statements.map((s) => `${s.line}:${s.kind}`)]),
    [['0101_xoa_du_lieu.sql', 'cli-fixture', 'refused', ['2:DROP COLUMN', '3:DROP TABLE']]], 'lõi + app mẫu không có tệp xoá nào khác');
  assert.match(plan.res.data.destructive[0].statements[1].text, /DROP TABLE IF EXISTS cli_fixture_scratch/);

  const text = cli(['migrate', 'plan'], { json: false });
  assert.equal(text.status, 0);
  assert.match(text.out, /refused {2}0101_xoa_du_lieu\.sql:2 {2}DROP COLUMN/);
  assert.match(text.out, /migrate apply will stop with MIGRATION_DESTRUCTIVE_UNREVIEWED/);

  const dry = cli(['migrate', 'apply', '--dry-run']);
  assert.equal(dry.status, 1, dry.out + dry.err);
  assert.equal(dry.res.error.code, 'MIGRATION_DESTRUCTIVE_UNREVIEWED');
  assert.equal(dry.res.error.details.dryRun, true); assert.equal(dry.res.error.details.destructive[0].verdict, 'refused');
  assert.match(dry.res.error.remedy, /bizcity:destructive-reviewed/);
  const dryText = cli(['migrate', 'apply', '--dry-run'], { json: false });
  assert.equal(dryText.status, 1); assert.match(dryText.out, /refused {2}0101_xoa_du_lieu\.sql:3 {2}DROP TABLE/); assert.match(dryText.err, /MIGRATION_DESTRUCTIVE_UNREVIEWED/);

  const real = cli(['migrate', 'apply']);
  assert.equal(real.status, 1, 'apply thật cũng dừng'); assert.equal(real.res.error.code, 'MIGRATION_DESTRUCTIVE_UNREVIEWED');
  assert.deepEqual(cli(['migrate', 'plan']).res.data.pending, plan.res.data.pending, 'không áp gì');

  writeFileSync(path.join(app, 'migrations', '0101_xoa_du_lieu.sql'), `-- bizcity:destructive-reviewed cột body và bảng nháp không còn dùng, đã sao lưu 2026-12-29\n${XOA}`);
  const ok = cli(['migrate', 'plan']);
  assert.equal(ok.res.data.wouldRefuse, false);
  assert.equal(ok.res.data.destructive[0].verdict, 'reviewed'); assert.match(ok.res.data.destructive[0].reason, /đã sao lưu 2026-12-29/);
  assert.match(cli(['migrate', 'plan'], { json: false }).out, /reason: cột body và bảng nháp/);
  const okDry = cli(['migrate', 'apply', '--dry-run']);
  assert.equal(okDry.status, 0, okDry.out + okDry.err); assert.equal(okDry.res.data.dryRun, true);
  const done = cli(['migrate', 'apply']);
  assert.equal(done.status, 0, done.out + done.err);
  assert.deepEqual(cli(['migrate', 'plan']).res.data, { pending: [], destructive: [], wouldRefuse: false });
});
