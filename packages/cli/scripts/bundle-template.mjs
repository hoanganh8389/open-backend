// [2026-12-28 08:21 PM Johnny Chu - Chu Hoàng Anh] OB-L2-OB01R2 — prepack: chép NGUYÊN templates/tarball-app (của OB-L4) vào gói CLI thành templates/app để `bizcity init` chạy không cần checkout lõi;
//   postpack: xoá bản chép. .gitignore đổi tên thành "gitignore" vì npm bỏ tệp .gitignore khỏi gói; init đổi lại tên. Không sửa tệp nào của mẫu nguồn.
import { cpSync, existsSync, renameSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PKG = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(PKG, '..', '..', 'templates', 'tarball-app');
// [2027-01-01 10:42 PM Johnny Chu - Chu Hoàng Anh] OB-L1 L-430 — DONG_GOI_TARGET: thư mục gói đích (bản chép tạm của dong-goi); không đặt ⇒ thư mục gói này
const OUT = path.join(process.env.DONG_GOI_TARGET ? path.resolve(process.env.DONG_GOI_TARGET) : PKG, 'templates', 'app');
const SKIP = new Set(['node_modules', 'data', '.env', '.env.run', '.owner-signin.txt', 'pnpm-lock.yaml', 'package-lock.json']);

const mode = process.argv[2];
rmSync(OUT, { recursive: true, force: true });
if (mode === 'copy') {
  if (!existsSync(path.join(SRC, 'package.json'))) { console.error(`bundle-template: no template at ${SRC}`); process.exit(1); }
  cpSync(SRC, OUT, { recursive: true, filter: (p) => !SKIP.has(path.basename(p)) });
  if (existsSync(path.join(OUT, '.gitignore'))) renameSync(path.join(OUT, '.gitignore'), path.join(OUT, 'gitignore'));
} else if (mode !== 'clean') { console.error('usage: bundle-template.mjs copy|clean'); process.exit(2); }
