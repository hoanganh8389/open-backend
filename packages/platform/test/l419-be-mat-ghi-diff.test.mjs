// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2027-01-02 03:44 PM Johnny Chu - Chu Hoàng Anh] OB-L4 L-419 — `be-mat --ghi` tính "đổi" bằng fp thô (khác luật `--check`) nên 18 mục chỉ đảo thứ tự union / khoá
//   bị ghi là ĐỔI; và `--ghi` dựng lại bề mặt chỉ từ import hiện tại nên bỏ 30 mục lõi vẫn xuất mà app không còn import (mất canh giữ).
import test from 'node:test';
import assert from 'node:assert/strict';
import { compare, fp, ghiDiff, ghiNext } from '../../../tools/be-mat.mjs';

const entry = (key, sig, usedBy = ['open-ketoan']) => ({ key, usedBy, sig, fp: fp(sig) });
const A = 'ZodEnum<{ base: "base"; allow: "allow"; role: "role"; }>';
const A2 = 'ZodEnum<{ base: "base"; role: "role"; allow: "allow"; }>'; // cùng API, khác thứ tự
const B = 'ZodEnum<{ base: "base"; role: "role"; }>'; // bỏ một thành viên ⇒ đổi thật
const L = '"error" | "fatal" | "warn" | "info"';
const L2 = '"info" | "warn" | "error" | "fatal"';

test('L-419: --ghi không gọi đảo thứ tự union / khoá là ĐỔI (cùng luật với --check)', () => {
  const old = [entry('platform/core/role-actions#rolesCreateAction', A), entry('platform/config/env#checkEnv', L)];
  const next = [entry('platform/core/role-actions#rolesCreateAction', A2), entry('platform/config/env#checkEnv', L2)];
  assert.notEqual(old[0].fp, next[0].fp); // fp thô khác — chính chỗ bản cũ báo nhầm
  assert.deepEqual(ghiDiff(old, next), { them: [], doi: [], mat: [] });
  assert.equal(compare({ entries: old }, new Map(next.map((e) => [e.key, e.sig])), new Map()).changed.length, 0);
});

test('L-419: đổi thật (bỏ thành viên union) vẫn là ĐỔI ở --ghi và ở --check; thêm / mất vẫn đếm', () => {
  const old = [entry('platform/a#x', A), entry('platform/a#gone', 'string')];
  const next = [entry('platform/a#x', B), entry('platform/a#new', 'number')];
  assert.deepEqual(ghiDiff(old, next), { them: ['platform/a#new'], doi: ['platform/a#x'], mat: ['platform/a#gone'] });
  const r = compare({ entries: [old[0]] }, new Map([['platform/a#x', B]]), new Map());
  assert.deepEqual(r.changed.map((c) => c.key), ['platform/a#x']);
});

test('L-419: --ghi giữ mục lõi vẫn xuất mà app không còn import; chỉ bỏ mục lõi không còn xuất', () => {
  const old = [entry('platform/core/tracing#withSpan', 'string', ['open-cake']), entry('platform/core/apps#gone', 'number'), entry('platform/a#used', A)];
  const imported = [entry('platform/a#used', A2)];
  const now = new Map([['platform/core/tracing#withSpan', 'string'], ['platform/a#used', A2]]); // apps#gone: lõi không còn xuất
  const next = ghiNext({ old, imported, now });
  assert.deepEqual(next.map((e) => e.key), ['platform/a#used', 'platform/core/tracing#withSpan']);
  assert.deepEqual(next.find((e) => e.key === 'platform/core/tracing#withSpan').usedBy, ['open-cake']); // giữ lịch sử ai từng dùng
  assert.deepEqual(ghiDiff(old, next), { them: [], doi: [], mat: ['platform/core/apps#gone'] });
});

test('L-419: --ghi --chi-goi chỉ đụng mục của gói đó', () => {
  const old = [entry('web-shell/form-kit#modalKey', 'string'), entry('platform/core/notify#myNotifications', 'number')];
  const next = ghiNext({ old, imported: [], now: new Map(), chiGoi: 'web-shell' });
  assert.deepEqual(next.map((e) => e.key), ['platform/core/notify#myNotifications']); // gói khác giữ nguyên; modalKey lõi không còn xuất ⇒ bỏ
});

test('L-419: --check báo (chỉ thông tin) mục đã ghi mà app hiện không import', () => {
  const snap = { entries: [entry('platform/a#x', A), entry('platform/a#y', 'string')] };
  const r = compare(snap, new Map([['platform/a#x', A], ['platform/a#y', 'string']]), new Map([['platform/a#x', { usedBy: new Set(['examples']) }]]));
  assert.deepEqual(r.notImported, ['platform/a#y']);
  assert.deepEqual([r.lost, r.changed, r.undeclared], [[], [], []]); // không làm --check trượt
});
