#!/usr/bin/env node
// [2026-12-29 09:52 PM Johnny Chu - Chu Hoàng Anh] AUTHZ-UAP — chụp 13 màn mockup phân quyền bằng Edge headless (cùng cách chup-hanh-trinh-item.mjs).
//   node docs/ui/mockup-src/chup-phan-quyen-uap.mjs [01 04 …]      # không tham số = chụp hết; EDGE="C:/…/msedge.exe" để đổi Edge
//   Không có Edge ⇒ báo SKIP (không tạo ảnh rỗng).
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.join(here, '..', 'mockup-shots');
const edge = process.env.EDGE || ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find(existsSync);
if (!edge) { console.log('SKIP: không thấy Edge (đặt EDGE=…)'); process.exit(0); }
const NAMES = ['trung-tam', 'to-chuc-pham-vi', 'so-quyen-module', 'thiet-ke-vai', 'gan-vai-cho-ngoi', 'quy-trinh-dieu-kien', 'vi-sao', 'xin-duyet-thu-hoi', 'nhap-bang-cu', 'so-do-erp', 'nhay-cam-phap-nhan', 'doi-chieu', 'phien-ban'];
const ids = NAMES.map((_, i) => String(i + 1).padStart(2, '0'));
const want = process.argv.slice(2).length ? process.argv.slice(2) : ids;
mkdirSync(out, { recursive: true });
let bad = 0;
for (const id of want) {
  if (!ids.includes(id)) { console.error('màn lạ: ' + id); process.exit(2); }
  const file = path.join(out, `uap-${id}-${NAMES[Number(id) - 1]}.png`);
  const url = pathToFileURL(path.join(here, 'phan-quyen-uap.html')).href + '#uap-' + id;
  const r = spawnSync(edge, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--window-size=1400,900', '--virtual-time-budget=3000', `--screenshot=${file}`, url], { encoding: 'utf8', timeout: 60000 });
  const ok = r.status === 0 && existsSync(file);
  if (!ok) bad += 1;
  console.log(ok ? `✔ ${id} → ${path.basename(file)}` : `✗ ${id}: ${r.stderr?.slice(0, 200) || r.status}`);
}
process.exit(bad ? 1 : 0);
