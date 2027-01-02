// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2027-01-02 01:57 PM Johnny Chu - Chu Hoàng Anh] OB-L5 ONE-SILK-GATE — `tool run silk.lanes` printed UNKNOWN in its header when the report said NO_TASKS:
//   the header vocabulary lacked NO_TASKS, so a valid "no child tasks in scope" read as unknown. NO_TASKS is its own state (not PASS, not UNKNOWN).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classify, TOOL_STATES } from '../src/toolchain.mjs';

const spec = { exits: {}, lines: {} };
test('every status of bizcity_lane_report@1 is shown as itself in the tool header', () => {
  for (const s of ['PASS', 'NO_TASKS', 'FAIL', 'INVALID', 'UNKNOWN']) {
    assert.ok(TOOL_STATES.includes(s), s);
    assert.equal(classify(spec, { status: 0, stdout: JSON.stringify({ status: s }), stderr: '' }), s);
  }
  assert.equal(classify(spec, { status: 0, stdout: JSON.stringify({ status: 'DIFFERS' }), stderr: '' }), 'UNKNOWN', 'an unknown word stays UNKNOWN');
});
