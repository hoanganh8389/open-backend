// [2026-12-27 09:36 AM Johnny Chu - Chu Hoàng Anh] LANES 953 — hợp đồng chung không còn Bàn điều tra của open-ketoan (màn /dev/ghi-so nghĩa kế toán, Sổ tay TH-xx).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as contracts from '@bizcity/contracts';

const src = fileURLToPath(new URL('../../contracts/src/', import.meta.url));

test('LANES 953: @bizcity/contracts không xuất Bàn điều tra của app', () => {
  for (const ten of ['DEV_SCREENS', 'DEV_PATHS', 'devParams', 'devLink', 'KICH_BAN', 'tachSoTay', 'nhatKyFilter', 'noiDungChoAI']) {
    assert.equal(ten in contracts, false, `${ten} còn trong @bizcity/contracts`);
  }
  assert.equal(existsSync(src + 'ban-dieu-tra.ts'), false);
});

test('LANES 953: không tệp nào của hợp đồng chung nhắc màn /dev/ghi-so', () => {
  const lo = readdirSync(src).filter((f) => f.endsWith('.ts') && readFileSync(src + f, 'utf8').includes('/dev/ghi-so'));
  assert.deepEqual(lo, []);
});
