// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2027-01-01 11:17 PM Johnny Chu - Chu Hoàng Anh] OB-L4 FR07 — measure-footprint crashed writing its markdown when every PS-01 workload run failed (FR07 attempt 3 on v0.9.19:
//   "TypeError: Cannot read properties of null (reading 'rounds')", exit 1, no .md). A record whose workload has no passing run still renders, and says so.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { markdown } from '../scripts/measure-footprint.mjs';

test('markdown of a record whose every workload run failed: no crash, the section says no run passed', () => {
  const rep = JSON.parse(readFileSync(new URL('../../../docs/receipts/LEAN-10-footprint.json', import.meta.url), 'utf8'));
  const runs = Array.from({ length: 5 }, () => ({ ok: false, error: 'permission denied to set role "oc_app"' }));
  const md = markdown({ ...rep, workload: { ...rep.workload, load: null, runs, summary: { ...rep.workload.summary, runs: 5, passed: 0, failed: 5 } } });
  assert.match(md, /## Workload PS-01 \(0\/5 runs passed; no run passed, so no load shape\)/);
  assert.match(md, /## Footprint of a fresh install/, 'the rest of the record is still there');
});
