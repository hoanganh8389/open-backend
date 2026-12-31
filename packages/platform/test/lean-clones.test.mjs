// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-31 04:54 AM Johnny Chu - Chu Hoàng Anh] OB-L2 LEAN-CLONE K1..K3 — ba bản chép jscpd gom về một chỗ; test này giữ hành vi:
//   K1 ddl / connectAdmin một bản ở site-provisioner (site-backup, site-lifecycle nạp được, không còn bản chép);
//   K2 lượt "chạy ngay" của lịch giờ / ngày và lịch cron ra cùng một ScheduleRun như trước;
//   K3 authorityUiError cho đúng kết quả của ba hàm uiErr cũ (so khác biệt trên nhiều dạng lỗi).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const src = (p) => readFileSync(path.join(ROOT, p), 'utf8');
const dist = (p) => pathToFileURL(path.join(ROOT, p)).href;

test('K1: ddl + connectAdmin chỉ còn ở site-provisioner; site-backup / site-lifecycle nạp được khi đứng đầu', () => {
  for (const f of ['packages/platform/src/db/site-backup.ts', 'packages/platform/src/db/site-lifecycle.ts']) {
    assert.ok(!/async function ddl\(/.test(src(f)), `${f} còn bản chép ddl`);
  }
  for (const m of ['packages/platform/dist/db/site-backup.js', 'packages/platform/dist/db/site-lifecycle.js', 'packages/platform/dist/db/site-provisioner.js']) {
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', `await import(${JSON.stringify(dist(m))});`], { encoding: 'utf8' });
    assert.equal(r.status, 0, `${m}: ${r.stderr}`);
  }
});

test('K1: site-provisioner xuất ddl + connectAdmin (bản dùng chung)', async () => {
  const { connectAdmin, ddl } = await import(dist('packages/platform/dist/db/site-provisioner.js'));
  assert.equal(typeof ddl, 'function');
  assert.equal(typeof connectAdmin, 'function');
});

test('K2: lượt manual của lịch ngày và lịch cron ra cùng ScheduleRun (date / hour theo giờ địa phương, by từ data rồi actor)', async () => {
  const { defineSchedule } = await import(dist('packages/platform/dist/core/jobs.js'));
  const got = [];
  const mk = (id, every) => defineSchedule({ id, module: 'lc', every, handle: async (_ctx, run) => { got.push(run); } });
  const daily = mk('lc.ngay', 'daily');
  const cron = mk('lc.cron', { cron: '0 7 * * *' });
  const env = (type, data) => ({ type, data, occurredAt: '2026-12-31T01:30:00.000Z', actor: { id: 'u-actor' } });
  await daily.handle({}, env('lc.ngay.run-requested', { by: 'u-by' }));
  await cron.handle({}, env('lc.cron.run-requested', { by: 'u-by' }));
  await daily.handle({}, env('lc.ngay.run-requested', {}));
  await cron.handle({}, env('lc.cron.run-requested', {}));
  assert.equal(got.length, 4);
  assert.deepEqual(got[0], got[1]);
  assert.deepEqual(got[2], got[3]);
  assert.equal(got[0].kind, 'manual');
  assert.equal(got[0].by, 'u-by');
  assert.equal(got[2].by, 'u-actor');
  assert.equal(got[0].at, '2026-12-31T01:30:00.000Z');
  assert.deepEqual(Object.keys(got[0]).sort(), ['at', 'by', 'date', 'hour', 'kind']);
});

test('K3: authorityUiError = ba hàm uiErr cũ (so khác biệt)', async () => {
  const { authorityError, authorityUiError } = await import(dist('packages/web-shell/dist/authority-model.js'));
  const old = (e) => { const x = authorityError((e ?? {})); return { message: x.message, ...(x.hint ? { hint: x.hint } : {}), code: x.code, ...(x.requestId ? { requestId: x.requestId } : {}) }; };
  const cases = [undefined, null, {}, { code: 'CONFLICT', message: 'm' }, { code: 'CONFLICT', details: { reason: 'EPOCH_NOT_AHEAD' }, requestId: 'r1' },
    { code: 'FORBIDDEN', details: { reason: 'lạ', remedy: { hint: 'làm X' } } }, { message: 'chỉ câu' }, new Error('boom')];
  for (const c of cases) assert.deepEqual(authorityUiError(c), old(c), JSON.stringify(c));
  for (const f of ['authority-handover.tsx', 'authority-mapping.tsx', 'authority-screen.tsx']) {
    assert.match(src(`packages/web-shell/src/${f}`), /const uiErr = authorityUiError;/, f);
  }
});
