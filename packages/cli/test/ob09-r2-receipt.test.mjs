// [2026-12-29 02:49 AM Johnny Chu - Chu Hoàng Anh] OB-L0 rescore (OB-L2) — OB09-R2 "measured": biên nhận docs/receipts/OB09-R2-quickstart.json phải là phép đo thật,
//   đầy đủ và còn khớp README mẫu: mỗi chế độ npm cache (lạnh / ấm) N ≥ 3 lượt, mọi lượt qua, đủ các bước đo, trung vị / lớn nhất tính lại đúng từ các lượt,
//   tổng = cộng các bước; câu lệnh trong biên nhận = khối bizcity:quickstart hiện tại; commit đo có trong kho; có máy / Node / npm / PostgreSQL.
//   Không đo lại ở đây (đo lại: packages/cli/scripts/measure-quickstart.mjs) — test này chỉ bảo đảm con số công bố là của phép đo đã chạy, không bị sửa tay.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { quickstartCommands, STEPS } from '../scripts/measure-quickstart.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const R = JSON.parse(readFileSync(path.join(REPO, 'docs/receipts/OB09-R2-quickstart.json'), 'utf8'));
const median = (xs) => { const s = [...xs].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const near = (a, b) => Math.abs(a - b) <= 0.15;

test('biên nhận OB09-R2: khuôn, máy, commit đo có trong kho', () => {
  assert.equal(R.schema, 'ob09-r2-quickstart@2'); // [2026-12-29 11:41 AM Johnny Chu - Chu Hoàng Anh] OB-L2-LEAN06 — @2 thêm preconditions + mốc (LEAN-06)
  for (const k of ['os', 'cpu', 'node', 'npm', 'postgres']) assert.ok(R.machine?.[k], `thiếu machine.${k}`);
  assert.equal(R.source?.dirty, false, 'đo trên cây sạch');
  // commit đo có thể là commit nhánh trước khi rebase (không nằm trên lịch sử main); chỉ đòi nó có thật trong kho
  const obj = spawnSync('git', ['cat-file', '-e', `${R.source.commit}^{commit}`], { cwd: REPO });
  assert.equal(obj.status, 0, `commit đo ${R.source.commit} phải có trong kho`);
});

test('biên nhận OB09-R2: câu lệnh = khối quick start hiện tại của README mẫu', () => {
  const now = quickstartCommands(readFileSync(path.join(REPO, 'templates/tarball-app/README.md'), 'utf8'));
  assert.deepEqual(R.commands, now, 'README đổi sau phép đo ⇒ đo lại (measure-quickstart.mjs)');
});

for (const mode of ['cold', 'warm']) {
  test(`biên nhận OB09-R2 (${mode}): N ≥ 3, mọi lượt qua, đủ bước, trung vị / lớn nhất tính lại đúng`, () => {
    const m = R.modes?.[mode];
    assert.ok(m, `thiếu chế độ ${mode}`);
    assert.ok(m.runs.length >= 3, 'N ≥ 3');
    assert.deepEqual([m.summary.runs, m.summary.passed, m.summary.failed], [m.runs.length, m.runs.length, 0]);
    for (const r of m.runs) {
      assert.equal(r.ok, true);
      assert.deepEqual(Object.keys(r.steps), STEPS, 'đủ các bước theo thứ tự');
      for (const s of STEPS) assert.ok(typeof r.steps[s] === 'number' && r.steps[s] > 0, `bước ${s} có thời gian`);
      assert.ok(Math.abs(r.total - STEPS.reduce((a, s) => a + r.steps[s], 0)) <= 0.5, 'tổng = cộng các bước (mỗi bước làm tròn 0,1 s)');
    }
    for (const k of [...STEPS, 'total']) {
      const xs = m.runs.map((r) => (k === 'total' ? r.total : r.steps[k]));
      assert.ok(near(m.summary.median[k], median(xs)), `trung vị ${k}`);
      assert.ok(near(m.summary.max[k], Math.max(...xs)), `lớn nhất ${k}`);
    }
  });
}

// [2026-12-30 07:34 PM Johnny Chu - Chu Hoàng Anh] OB-L2-OB09R2-0918 — bản đo 0.9.17 giữ làm lịch sử (không ghi đè lặng lẽ);
//   bản hiện hành đo trên tài sản GitHub Release đã phát hành (không đóng gói từ cây nguồn), đúng tag mà README mẫu ghim.
test('biên nhận OB09-R2: bản 0.9.17 còn làm lịch sử, bản hiện hành đo trên release đã phát hành', () => {
  const old = JSON.parse(readFileSync(path.join(REPO, 'docs/receipts/OB09-R2-quickstart-0.9.17.json'), 'utf8'));
  assert.equal(old.version, '0.9.17');
  assert.equal(R.artifact?.source, 'github-release', 'đo trên tài sản release, không phải gói từ cây nguồn');
  const pin = /releases\/download\/(v\d+\.\d+\.\d+)\//.exec(readFileSync(path.join(REPO, 'templates/tarball-app/README.md'), 'utf8'))?.[1];
  assert.equal(R.artifact.tag, pin, 'tag đã đo = tag README mẫu ghim');
  assert.equal(R.release, pin, 'G15 (#1260): top-level release = target tag');
  assert.equal(R.version, pin.slice(1));
  for (const a of R.artifact.assets) assert.equal(a.sha256, a.releaseDigest, `${a.name}: sha256 = digest release`);
});
