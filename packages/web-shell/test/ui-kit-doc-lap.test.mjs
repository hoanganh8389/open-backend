// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-27 09:46 AM Johnny Chu - Chu Hoàng Anh] LANES 980 — ui-kit dùng được mà không kéo khung (G-1 / G-2, PHASE-005 · 10-GOI):
//   nhập `@bizcity/web-shell/ui-kit.js` chỉ được nạp đúng tám tệp dưới đây và React. Thêm phụ thuộc mới vào ui-kit (vd `components.js`)
//   ⇒ đỏ: hoặc bỏ phụ thuộc, hoặc ghi lý do và sửa danh sách. Giữ vùng này hẹp thì tách gói `@bizcity/ui-kit` sau này chỉ là dời tệp.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DIST = fileURLToPath(new URL('../dist/', import.meta.url));

/** Các tệp dist mà một tệp kéo theo (theo `import` / `export … from` tương đối), và gói ngoài. */
function vungNhap(dir, start) {
  const seen = new Set();
  const ngoai = new Set();
  const q = [start];
  while (q.length) {
    const f = q.pop();
    if (seen.has(f)) continue;
    seen.add(f);
    const s = readFileSync(path.join(dir, f), 'utf8');
    // Chỉ đầu dòng: chuỗi chữ trong thân tệp (vd "import …" trong một câu) không phải lệnh nhập.
    for (const m of s.matchAll(/^\s*(?:import|export)\b[^'"]*?\bfrom\s*['"]([^'"]+)['"]|^\s*import\s*['"]([^'"]+)['"]/gm)) {
      const x = m[1] ?? m[2];
      if (x.startsWith('.')) q.push(path.posix.normalize(path.posix.join(path.posix.dirname(f), x)));
      else ngoai.add(x);
    }
    for (const m of s.matchAll(/\bimport\(\s*['"]([^'"]+)['"]\s*\)/g)) {
      if (m[1].startsWith('.')) q.push(path.posix.normalize(path.posix.join(path.posix.dirname(f), m[1])));
      else ngoai.add(m[1]);
    }
  }
  return { tep: [...seen].sort(), ngoai: [...ngoai].sort() };
}

const DUOC_PHEP = ['format.js', 'i18n-core.js', 'i18n.js', 'shell-messages.js', 'style-el.js', 'ui-kit-css.js', 'ui-kit-tokens.js', 'ui-kit.js'];

test('LANES 980: ui-kit chỉ kéo tám tệp của nó và React — không kéo thành phần khung', () => {
  const { tep, ngoai } = vungNhap(DIST, 'ui-kit.js');
  assert.deepEqual(tep, DUOC_PHEP, 'ui-kit kéo thêm tệp của khung — bỏ phụ thuộc hoặc ghi lý do rồi sửa DUOC_PHEP');
  assert.deepEqual(ngoai.filter((x) => x !== 'react' && x !== 'react/jsx-runtime'), [], 'ui-kit chỉ được phụ thuộc React');
});

test('LANES 980: máy đo bắt được phụ thuộc mới (khung đầy đủ kéo nhiều hơn ui-kit)', () => {
  const khung = vungNhap(DIST, 'index.js').tep;
  assert.ok(khung.includes('components.js'), 'index.js phải kéo components.js — máy đo hỏng nếu không thấy');
  assert.ok(khung.length > DUOC_PHEP.length * 3);
});
