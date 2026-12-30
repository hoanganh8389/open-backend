// [2026-12-29 11:27 AM Johnny Chu - Chu Hoàng Anh] OB-L2-LEAN06 — LEAN-06 "time to first backend and to first authenticated CRUD measured, preconditions stated".
//   Phép đo là scripts/measure-quickstart.mjs (OB09-R2): chạy đúng khối bizcity:quickstart của mẫu app, từ gói phát hành, ngoài kho, CSDL rỗng, N lượt.
//   Tệp này kiểm BẢN GHI đã cam kết (docs/receipts/OB09-R2-quickstart.json): đo đúng khối README hiện tại, mỗi chế độ có lượt đạt, lượt hỏng nêu bước + lỗi,
//   số tổng hợp khớp các lượt, có hai mốc (backend đầu tiên, CRUD có xác thực đầu tiên) và danh sách điều kiện. Không có mục tiêu thời gian (chờ chủ, FR07).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkRecord, milestones, summary, quickstartCommands, preconditionsFor, FIRST_BACKEND_STEPS } from '../scripts/measure-quickstart.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const rec = JSON.parse(readFileSync(path.join(REPO, 'docs', 'receipts', 'OB09-R2-quickstart.json'), 'utf8'));
const commands = quickstartCommands(readFileSync(path.join(REPO, 'templates', 'tarball-app', 'README.md'), 'utf8'));

test('LEAN-06 bản ghi đã cam kết: đúng khối README hiện tại, lượt đạt mỗi chế độ, số khớp lượt, có mốc + điều kiện', () => {
  assert.deepEqual(checkRecord(rec, commands), []);
  for (const [mode, m] of Object.entries(rec.modes)) {
    for (const k of ['firstBackendS', 'firstCrudS']) assert.equal(typeof m.summary.milestones[k].median, 'number', `${mode} ${k}`);
    assert.ok(m.summary.milestones.firstCrudS.median >= m.summary.milestones.firstBackendS.median, `${mode}: CRUD đầu tiên đến sau backend đầu tiên`);
  }
  const md = readFileSync(path.join(REPO, 'docs', 'receipts', 'OB09-R2-quickstart.md'), 'utf8');
  assert.match(md, /Time to first backend \(ready\): median [0-9.]+ s/);
  assert.match(md, /Time to first authenticated CRUD: median [0-9.]+ s/);
  for (const p of preconditionsFor(rec)) assert.ok(md.includes(p), `md nêu điều kiện: ${p.slice(0, 40)}`);
});

test('LEAN-06 mốc = cộng các bước đã đo; backend đầu tiên dừng ở start-ready', () => {
  assert.deepEqual(FIRST_BACKEND_STEPS, ['init', 'install', 'migrate', 'install-modules', 'bootstrap', 'start-ready']);
  assert.deepEqual(milestones({ ok: true, steps: { init: 1, install: 2, migrate: 0.5, 'install-modules': 0.25, bootstrap: 0.25, 'start-ready': 1, 'first-crud': 0.6 } }), { firstBackendS: 5, firstCrudS: 5.6 });
});

test('LEAN-06 checkRecord bắt được: khối README khác, thiếu điều kiện, lượt hỏng không nêu lỗi, tổng hợp lệch, cây bẩn, khuôn cũ', () => {
  const clone = () => JSON.parse(JSON.stringify(rec));
  const has = (r, re, cmds = commands) => assert.ok(checkRecord(r, cmds).some((e) => re.test(e)), JSON.stringify(checkRecord(r, cmds)));
  has(rec, /another quick start block/, [...commands, 'npm run extra']);
  const a = clone(); delete a.preconditions; has(a, /preconditions/);
  const b = clone(); const mode = Object.keys(b.modes)[0]; b.modes[mode].runs.push({ ok: false, steps: {} }); has(b, /without step and error/);
  const c = clone(); c.modes[mode].summary.median.total += 1; has(c, /summary does not match/);
  const d = clone(); d.source.dirty = true; has(d, /dirty/);
  const e = clone(); e.schema = 'ob09-r2-quickstart@1'; has(e, /need ob09-r2-quickstart@2/);
  const f = clone(); f.modes[mode].runs = f.modes[mode].runs.map((r) => ({ ...r, ok: false, failedStep: 'install', error: 'x' })); f.modes[mode].summary = summary(f.modes[mode].runs); has(f, /no passing run/);
});
