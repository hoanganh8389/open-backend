// [2027-01-02 07:22 PM Johnny Chu - Chu Hoàng Anh] OB-L1 L-424 — bộ chọn test (bizcity-test plan --impact) không còn coi các nguồn lớn nhất là "broad":
//   trên #1430, 295 / 303 tệp được chọn là broad; sáu nguồn dưới đây kéo 152 tệp. Mỗi nguồn khai thẻ `@bizcity-impact` (hoặc bỏ cái bẫy của bộ đọc),
//   nên một thay đổi không chạm tới chúng không kéo theo các test đó.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const BT = path.join(REPO, 'packages', 'testing', 'bin', 'bizcity-test.mjs');
const SOURCES = [
  'packages/platform/src/core/migration-console.ts', // quét thư mục migration do bên gọi truyền vào
  'examples/app.mjs', // nạp lõi qua đường tính tới packages/platform/dist
  'packages/testing/src/evidence/store.ts', // quét sổ bằng chứng lúc chạy
  'packages/cli/src/upgrade.mjs', // quét thư mục app do bên gọi truyền vào
  'packages/testing/src/index.ts', // chữ "import(...)" trong một câu báo lỗi bị đọc thành import động
  'packages/platform/src/core/evidence-export.ts', // quét thư mục do bên gọi truyền vào
];

test('L-424: sáu nguồn lớn nhất không còn làm test "broad" trong bộ chọn', () => {
  const r = spawnSync(process.execPath, [BT, 'plan', '--shadow-since', 'HEAD', '--impact', '--json'], { cwd: REPO, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  assert.equal(r.status, 0, `${r.stdout}${r.stderr}`.slice(-600));
  const broad = new Map();
  for (const i of JSON.parse(r.stdout).shadow.impacted) {
    for (const why of i.reasons) {
      const m = /^broad: (\S+?): (.*)$/.exec(why);
      if (m && SOURCES.includes(m[1])) broad.set(m[1], [...(broad.get(m[1]) ?? []), `${i.file} (${m[2]})`]);
    }
  }
  assert.deepEqual([...broad].map(([src, files]) => `${src}: ${files.length} tệp, vd ${files[0]}`), []);
});
