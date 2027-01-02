// [2027-01-02 01:36 PM Johnny Chu - Chu Hoàng Anh] OB-L5 L-407 — a red kiem-uif sub-check must show its OWN reason and time in the merge-gate log. The gate
//   keeps only the last 8 lines of a failing tool; kiem-uif printed every finding in check order, so UIF-C15.coverage (red only because C8 was red) filled
//   the tail and UIF-C8.record's reason (a timeout) was cut off (#1414 gate). No timeout is changed here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runSuite } from '../../../tools/lib/db-suite.mjs';
import { renderReport } from '../../../tools/lib/uif-report.mjs';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const GATE_TAIL = 8; // tools/kiem-truoc-merge.mjs prints the last 8 lines of a failing check
const tail = (lines) => lines.slice(-GATE_TAIL).join('\n');

test('L-407: the gate tail names the red sub-check, its own reason and its time, even when a derived check lists many lines after it', () => {
  const results = [
    { id: 'UIF-C7.step', status: 'PASS', summary: 'ok', findings: [] },
    { id: 'UIF-C8.record', status: 'FAIL', summary: 'hết giờ sau 240 s (chạy 240.0 s, tín hiệu SIGTERM): cổng đã giết bộ test, 9 test đã qua trước đó', findings: ['hết giờ sau 240 s (chạy 240.0 s, tín hiệu SIGTERM): cổng đã giết bộ test, 9 test đã qua trước đó', 'bằng chứng: C:/tmp/x.json'], ms: 240012 },
    { id: 'UIF-C9.journey', status: 'PASS', summary: 'ok', findings: [], ms: 5000 },
    { id: 'UIF-C15.coverage', status: 'FAIL', summary: '9 lỗi', findings: Array.from({ length: 9 }, (_, i) => `UIF-AT${String(i + 4).padStart(2, '0')}: kiểm tra chứng minh nó đang đỏ (UIF-C8.record)`) },
  ];
  const out = tail(renderReport(results, 'kiem-uif: 2 PASS · 2 FAIL · 0 SKIP — FAIL'));
  assert.match(out, /UIF-C8\.record/);
  assert.match(out, /hết giờ sau 240 s/);
  assert.match(out, /240012 ms/);
  assert.match(out, /kiem-uif: 2 PASS · 2 FAIL/, 'the verdict stays the last line');
  assert.doesNotMatch(out.split('\n').filter((l) => /gốc|root/i.test(l)).join('\n'), /UIF-C15\.coverage/, 'a check red only because of others is not a root');
});

test('L-407: every suite result carries its run time (PASS and FAIL), so the reason line can show it', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'l407-'));
  const f = path.join(dir, 'a.test.mjs'); writeFileSync(f, "import { test } from 'node:test';\ntest('x', () => {});\n");
  const r = runSuite({ id: 'X', file: f, minTests: 1, what: 'w', evidenceDir: dir });
  assert.equal(r.status, 'PASS');
  assert.equal(typeof r.ms, 'number');
});
