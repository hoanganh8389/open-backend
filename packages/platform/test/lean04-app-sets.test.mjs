// [2026-12-29 11:39 AM Johnny Chu - Chu Hoàng Anh] OB-L3 LEAN-04 — tương thích khi cài mới: mọi tệp up của app (bản cài mới coi mọi tệp là chưa áp) qua cổng xoá dữ liệu.
//   Cần bản checkout của app: LEAN04_APP_DIRS="<thư mục>;<thư mục>…" (open-ketoan db/migrations + control-migrations + modules/*/migrations, open-kiot, open-cake). Không có ⇒ SKIP.
//   Không nằm trong danh sách kiểm của cổng LEAN-04 (cổng không phụ thuộc kho khác); kết quả lần chạy ghi ở PR.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

const S = await import('../dist/db/migration-safety.js');
const APP_DIRS = (process.env.LEAN04_APP_DIRS ?? '').split(';').filter(Boolean);
test('cài mới từ dãy up đầy đủ của app (open-ketoan / open-kiot / open-cake): cổng không chặn tệp nào', { skip: !APP_DIRS.length && 'không có LEAN04_APP_DIRS' }, () => {
  let n = 0;
  for (const d of APP_DIRS) {
    for (const f of readdirSync(d).filter((x) => /^\d{4}_.+\.sql$/.test(x))) {
      n += 1; const r = S.reviewMigrationSql(readFileSync(path.join(d, f), 'utf8'));
      assert.notEqual(r.status, 'unreviewed', `${d}/${f}: ${JSON.stringify(r.statements)}`);
    }
  }
  assert.ok(n > 0);
});

