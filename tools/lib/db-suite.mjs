// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-31 11:34 PM Johnny Chu - Chu Hoàng Anh] OB-L3 L-388 — chạy một bộ node --test cần CSDL cho kiem-uif (tách khỏi tools/kiem-uif.mjs để thử được không cần CSDL).
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { tapErrors } from './tap-errors.mjs';

/**
 * Chạy `node --test --test-reporter=tap <file>` và chấm: PASS khi thoát 0, fail=0, số test ≥ minTests, không test nào bỏ qua.
 * [2026-12-31 11:36 PM Johnny Chu - Chu Hoàng Anh] OB-L3 L-388 — hết giờ (spawnSync giết bộ test) là MỘT lỗi riêng "hết giờ sau N s", không kể là
 *   test đỏ / thiếu test; mọi lần FAIL ghi tệp bằng chứng (stdout, stderr, status, signal, error, thời gian chạy) vào `evidenceDir` (mặc định thư mục
 *   tạm của máy, ngoài cây repo) và in đường dẫn trong findings. Trước đây cổng chỉ giữ số đếm TAP ⇒ ca "chỉ chạy 1 test" không biết vì sao dừng.
 * @returns {{ status: 'PASS'|'FAIL', summary: string, findings: string[], evidence?: string }}
 */
export function runSuite({ id = 'suite', file, minTests, what, env = {}, timeout = 240000, after, evidenceDir = path.join(tmpdir(), 'kiem-uif-bang-chung') }) {
  const { NODE_TEST_CONTEXT, ...base } = process.env; // con của node --test không được báo về runner cha (khi chính hàm này chạy trong một test)
  const t0 = Date.now();
  const r = spawnSync(process.execPath, ['--test', '--test-reporter=tap', file], { env: { ...base, ...env }, encoding: 'utf8', timeout });
  const elapsedMs = Date.now() - t0;
  const n = (k) => Number(new RegExp('^# ' + k + ' ([0-9]+)', 'm').exec(r.stdout ?? '')?.[1] ?? NaN);
  const pass = n('pass'), fail = n('fail'), skip = n('skipped'), tests = n('tests');
  const timedOut = r.error?.code === 'ETIMEDOUT';
  const f = [];
  if (timedOut) {
    const done = (String(r.stdout ?? '').match(/^ok \d+ /gm) ?? []).length;
    f.push(`hết giờ sau ${Math.round(timeout / 1000)} s (chạy ${(elapsedMs / 1000).toFixed(1)} s, tín hiệu ${r.signal ?? '—'}): cổng đã giết bộ test, ${done} test đã qua trước đó — không phải test đỏ`);
  } else {
    if (r.status !== 0 || fail !== 0) f.push(`bộ test thoát ${r.status}, fail=${fail}${r.error ? ` (${r.error.code ?? r.error.message})` : ''}`, ...tapErrors(r.stdout).map((x) => `assertion đỏ: ${x}`));
    if (!(tests >= minTests)) f.push(`chỉ chạy ${tests} test (cần ≥ ${minTests})`);
    if (skip) f.push(`${skip} test bị bỏ qua — không tính là PASS`);
  }
  // [2027-01-02 01:37 PM Johnny Chu - Chu Hoàng Anh] OB-L5 L-407 — every result carries its run time, so a red check's reason line can show it
  if (!f.length) return { status: 'PASS', summary: `${pass}/${tests} test PostgreSQL thật qua — ${what}${after ? after() : ''}`, findings: f, ms: elapsedMs };
  let evidence;
  try {
    mkdirSync(evidenceDir, { recursive: true });
    evidence = path.join(evidenceDir, `${id.replace(/[^\w.-]/g, '_')}-${new Date(t0).toISOString().replace(/[:.]/g, '-')}-${process.pid}.json`);
    writeFileSync(evidence, JSON.stringify({ id, file, startedAt: new Date(t0).toISOString(), elapsedMs, timeoutMs: timeout, timedOut, status: r.status, signal: r.signal, error: r.error ? { code: r.error.code ?? null, message: r.error.message } : null, counts: { tests, pass, fail, skip }, stdout: r.stdout ?? '', stderr: r.stderr ?? '' }, null, 2));
    f.push(`bằng chứng: ${evidence}`);
  } catch (e) { f.push(`không ghi được tệp bằng chứng (${e.code ?? e.message})`); }
  return { status: 'FAIL', summary: f.join('; '), findings: f, evidence, ms: elapsedMs };
}
