// [2026-12-11 10:38 PM Johnny Chu - Chu Hoàng Anh] S046-8 lát 3c-1 — một thao tác sao lưu trong MỘT tiến trình (như lệnh của người vận hành; DATABASE_URL chọn CSDL).
//   argv[2] = JSON { op: 'create' | 'check' | 'verify', … }. In JSON { ok, data | error } rồi thoát 0 / 1.
import { fileURLToPath } from 'node:url';
import tools from './docker-pg-tools.mjs';

const arg = JSON.parse(process.argv[2]);
const TOOLS = fileURLToPath(new URL('./docker-pg-tools.mjs', import.meta.url));
const S = await import('../../dist/index.js');
let out;
try {
  let data;
  if (arg.op === 'create') data = await S.createBackup({ dir: arg.dir, keep: arg.keep, prefix: arg.prefix, lock: arg.lock ?? null, tools, ...(arg.now ? { now: () => new Date(arg.now) } : {}) });
  else if (arg.op === 'check') data = await S.checkBackup(arg.file);
  else if (arg.op === 'migrate') data = await S.migrate(); // [2026-12-31 05:43 PM Johnny Chu - Chu Hoàng Anh] OB-L3 BACKUP-C — migrate as this DATABASE_URL (the README owner)
  else data = await S.verifyBackup({ file: arg.file, adminUrl: arg.adminUrl, verify: arg.verify ?? null, lock: arg.lock ?? null, toolsModule: TOOLS, keepDatabase: !!arg.keepDatabase });
  out = { ok: true, data };
} catch (e) {
  out = { ok: false, error: { code: e.code ?? e.name, message: e.message, details: e.details ?? [] } };
}
await S.closeDatabase().catch(() => {});
process.stdout.write(JSON.stringify(out));
// [2026-12-29 03:03 AM Johnny Chu - Chu Hoàng Anh] CER-06A — không process.exit(): thoát ngay sau khi đóng pool từng làm node trên Windows huỷ tiến trình (0xC0000409, mất dòng JSON)
process.exitCode = out.ok ? 0 : 1;
