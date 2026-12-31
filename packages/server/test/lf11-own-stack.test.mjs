// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-31 09:55 PM Johnny Chu - Chu Hoàng Anh] OB-L4 (OB-L0 2026-12-31) — the stale-stack sweep of lf11-compose-proxy never touches a stack that is not its own. No Docker.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { staleOwnProjects } from './fixtures/lf11-own-stack.mjs';

const H = 3600_000;
const NOW = Date.parse('2026-12-31T22:00:00Z');
const own = (p, ageH, dir = `C:\\Temp\\oc-lf11-cpx-ab12\\app`) => ({ project: p, workingDir: dir, created: NOW - ageH * H });

test('sweep: an old stack of this test is taken down; a young one is left (it may be a run in progress)', () => {
  assert.deepEqual(staleOwnProjects([own('oclf11cpxa1b2c3', 3), own('oclf11cpxa1b2c3', 3), own('oclf11cpxd4e5f6', 0.5, '/tmp/oc-lf11-cpx-zz/app')], NOW, 2 * H), ['oclf11cpxa1b2c3']);
});

test('sweep: a stack with another project prefix is never touched, however old', () => {
  const others = ['openketoan', 'oclf11cpx', 'oclf11cpxA1B2C3', 'xoclf11cpxa1b2c3', 'oclf11cpxa1b2c3d', 'ob15compose1a2b3c', 'zalo-hub', 'oclf11cp1a2b3c'];
  assert.deepEqual(staleOwnProjects(others.map((p) => own(p, 100)), NOW, 2 * H), []);
});

test('sweep: the right prefix but a working dir that is not this test\'s temp folder is never touched', () => {
  const rows = [own('oclf11cpxa1b2c3', 100, 'D:\\projects\\open-ketoan'), own('oclf11cpxb1b2c3', 100, '/home/owner/app'), own('oclf11cpxc1b2c3', 100, ''), { project: 'oclf11cpxd1b2c3', created: NOW - 100 * H }];
  assert.deepEqual(staleOwnProjects(rows, NOW, 2 * H), []);
});

test('sweep: one foreign container in a project keeps the whole project untouched; unknown age keeps it too', () => {
  assert.deepEqual(staleOwnProjects([own('oclf11cpxa1b2c3', 5), own('oclf11cpxa1b2c3', 5, '/srv/other')], NOW, 2 * H), []);
  assert.deepEqual(staleOwnProjects([{ ...own('oclf11cpxa1b2c3', 5), created: NaN }], NOW, 2 * H), []);
});
