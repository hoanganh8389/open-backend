// [2026-11-28 07:41 PM Johnny Chu - Chu Hoàng Anh] S001-T — khung test chạy thật cho lõi: mỗi tệp test một CSDL mới trên máy chủ TEST_DATABASE_URL,
// áp migration lõi (packages/platform/db/migrations), rồi mới nạp mã dist (mã đọc DATABASE_URL lúc nạp). Không có TEST_DATABASE_URL ⇒ test CSDL bỏ qua.
// [2026-12-01 02:08 PM Johnny Chu - Chu Hoàng Anh] LOI-DA-GAP L-97 — --shm-size=1g (mặc định 64 MB của Docker làm máy thử sập khi nhiều phiên); dọn CSDL cũ: node tools/don-csdl-thu.mjs
// Dựng máy chủ thử: docker run -d --name oc-test-pg --shm-size=1g -e POSTGRES_USER=octest -e POSTGRES_PASSWORD=octest -p 127.0.0.1:55499:5432 postgres:16-alpine
//                  TEST_DATABASE_URL=postgres://octest:octest@127.0.0.1:55499/postgres pnpm test
import pg from 'pg';
// [2026-11-29 04:34 PM Johnny Chu - Chu Hoàng Anh] HOTFIX-TEST — tên CSDL thử có hậu tố theo worktree: nhiều lane dùng chung một máy Postgres thử; tên cố định ⇒ DROP DATABASE … WITH (FORCE) của lane này cắt kết nối test của lane kia (tệp hỏng lúc nạp, chập chờn)
import { createHash, randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

// [2026-12-19 05:35 PM Johnny Chu - Chu Hoàng Anh] L-216 (lặp L-07) — lõi ghi run-log vào DATA_DIR, mặc định ./data = thư mục đang chạy (packages/platform khi chạy test)
//   ⇒ ba tệp data/nhat-ky/kiem-khai-bao/*.jsonl của test đã lọt vào git và làm cây làm việc bẩn giữa lượt. Tệp test chưa đặt DATA_DIR thì dùng thư mục tạm
//   riêng của tiến trình (tệp test tự đặt sau đó vẫn thắng: run-log đọc biến lúc ghi).
if (!process.env.DATA_DIR) process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), 'oc-test-data-'));

export const base = process.env.TEST_DATABASE_URL;
export const skip = !base && 'không có TEST_DATABASE_URL';

// [2026-11-29 04:34 PM Johnny Chu - Chu Hoàng Anh] HOTFIX-TEST — tên CSDL thử có hậu tố theo worktree: nhiều lane dùng chung một máy Postgres thử; tên cố định ⇒ DROP DATABASE … WITH (FORCE) của lane này cắt kết nối test của lane kia (tệp hỏng lúc nạp, chập chờn)
/** Hậu tố tên CSDL thử của worktree này: 6 hex của SHA-256 đường dẫn gốc repo (ổn định giữa các lần chạy ⇒ lần sau xoá được bản cũ). TEST_DB_SUFFIX ghi đè. */
export const HAU_TO = (process.env.TEST_DB_SUFFIX ?? createHash('sha256').update(fileURLToPath(new URL('../../..', import.meta.url)).toLowerCase()).digest('hex').slice(0, 6)).replace(/[^a-z0-9_]/g, '');
/** Tên CSDL thử thật của tên logic `name` (vd 'oc_t_entity' ⇒ 'oc_t_entity_1a2b3c'). */
export const tenCsdl = (name) => (HAU_TO ? `${name}_${HAU_TO}` : name);

// [2026-12-30 12:12 AM Johnny Chu - Chu Hoàng Anh] OB-L3 — L-292: CSDL thử RIÊNG TỪNG TIẾN TRÌNH. Tên chỉ theo worktree ⇒ hai bản của cùng một tệp test chạy cùng lúc (hai cổng trên
//   một máy, hay chạy tay trong lúc cổng chạy) dùng chung một CSDL: bản sau DROP … WITH (FORCE) / CREATE ⇒ bản trước đỏ ("duplicate key … pg_database_datname_index",
//   kết nối bị cắt). Nay csdlMoi / csdlTrong tạo `<tên>_<hậu tố worktree>_p<pid>_<4 hex>` (đọc được trong pg_stat_activity), xoá khi tiến trình kết thúc
//   (beforeExit), và lần tạo đầu của tiến trình quét bỏ CSDL `…_<hậu tố worktree>_p<pid>_…` của tiến trình đã chết (không phiên nối, không FORCE).
//   Tên logic và hậu tố worktree của vai / dump / khoá module giữ nguyên (không đổi nghĩa test).
/** Hậu tố riêng của tiến trình này: `p<pid>_<4 hex>` (4 hex ngẫu nhiên: pid có thể được dùng lại). */
export const HAU_TO_TIEN_TRINH = `p${process.pid}_${randomBytes(2).toString('hex')}`;
/** Tên CSDL thật mà csdlMoi / csdlTrong tạo cho tên logic `name` trong tiến trình này (cố định trong tiến trình ⇒ biết trước được, vd đặt env trước khi tạo). */
export const tenCsdlRieng = (name) => `${tenCsdl(name)}_${HAU_TO_TIEN_TRINH}`;
/** pid ghi trong tên một CSDL riêng tiến trình của worktree `hauTo`, hoặc null. Thuần. */
export function pidCuaCsdl(name, hauTo = HAU_TO) {
  const m = new RegExp(`^oc_t_[a-z0-9_]+${hauTo ? `_${hauTo}` : ''}_p(\\d+)_[0-9a-f]{4}$`).exec(name);
  return m ? Number(m[1]) : null;
}
/** Tiến trình `pid` còn sống trên máy này không (EPERM = có, của người khác). */
export function conSong(pid) { try { process.kill(pid, 0); return true; } catch (e) { return e?.code === 'EPERM'; } }
// [2026-12-31 04:41 PM Johnny Chu - Chu Hoàng Anh] OB-L3 H1 (L-331) — a database's system role (0042) lives on the whole server: it goes with the database, or every test run leaves one behind.
//   Its name is fixed from the database name (bizcity_system_role()), so it is computed here without connecting to the database.
export async function xoaCsdl(admin, name, force = false) {
  await admin.query(`DROP DATABASE IF EXISTS ${name}${force ? ' WITH (FORCE)' : ''}`);
  await admin.query("SELECT format('DROP ROLE IF EXISTS %I', 'bizcity_sys_' || left(md5('bizcity-system@1:' || $1::text), 12)) AS q", [name]).then((r) => admin.query(r.rows[0].q));
}
const daTao = new Set();
let daQuet = false;
let daHenXoa = false;
/** Lần đầu trong tiến trình: xoá CSDL riêng của tiến trình ĐÃ CHẾT (cùng worktree); mỗi lần: xoá tên cũ chỉ theo worktree (trước L-292). Chỉ khi không ai nối — không FORCE. */
async function quetCu(admin, logical) {
  await xoaCsdl(admin, tenCsdl(logical)).catch(() => {}); // bản khác đang nối ⇒ Postgres từ chối ⇒ giữ
  if (daQuet) return;
  daQuet = true;
  const { rows } = await admin.query(String.raw`SELECT d.datname AS name, (SELECT count(*)::int FROM pg_stat_activity a WHERE a.datname = d.datname) AS conns FROM pg_database d WHERE d.datname LIKE 'oc\_t\_%'`);
  for (const r of rows) {
    const pid = pidCuaCsdl(r.name);
    if (pid === null || pid === process.pid || r.conns > 0 || conSong(pid)) continue;
    await xoaCsdl(admin, r.name).catch(() => {});
  }
}
/** Ghi nhận CSDL vừa tạo; lần đầu hẹn xoá mọi CSDL đã tạo khi tiến trình kết thúc (beforeExit; chết bất thường ⇒ lần chạy sau quét). */
function henXoa(name) {
  daTao.add(name);
  if (daHenXoa) return;
  daHenXoa = true;
  let dangXoa = false;
  process.on('beforeExit', async () => {
    if (dangXoa || !daTao.size) return;
    dangXoa = true;
    const admin = new pg.Client({ connectionString: base });
    try {
      await admin.connect();
      for (const n of daTao) await xoaCsdl(admin, n, true).catch(() => {});
    } catch { /* máy thử không nối được: lần sau quét */ } finally { daTao.clear(); await admin.end().catch(() => {}); }
  });
}

// [2026-11-30 11:36 PM Johnny Chu - Chu Hoàng Anh] HOTFIX-TEST — CREATE DATABASE sao từ template1; phiên KHÁC đang ở template1 (lane khác cùng lúc CREATE DATABASE
//   trên máy thử dùng chung) ⇒ Postgres từ chối 55006 "source database template1 is being accessed by other users" ⇒ csdlMoi ném ở cấp tệp ⇒ cả tệp
//   "test failed" mà không ca nào trượt (gặp 4 lần ngày 2026-11-30: dien-tap, event-engine-spec, item-uom, documents-events). Thử lại có giãn nhịp + jitter;
//   lỗi khác ném ngay.
/** CREATE DATABASE `name` bằng kết nối quản trị `admin`, thử lại khi template1 đang bận (55006). */
export async function taoCsdl(admin, name, { tries = 40, nghi = (n) => Math.min(1500, 50 * 2 ** n) * (0.5 + Math.random() / 2) } = {}) {
  for (let n = 0; ; n += 1) {
    // [2026-12-27 12:42 PM Johnny Chu - Chu Hoàng Anh] L-254 — CSDL thử tắt truy vấn song song: Postgres trong Docker chỉ có /dev/shm 64 MB, truy vấn song song xin thêm ⇒ "No space left on device" ⇒ tiến trình segfault ⇒ máy chủ khởi động lại, cắt mọi kết nối của mọi tệp đang chạy.
    try { await admin.query(`CREATE DATABASE ${name}`); await admin.query(`ALTER DATABASE ${name} SET max_parallel_workers_per_gather = 0`); return; } catch (e) {
      if (e?.code !== '55006' || n >= tries - 1) throw e;
      await new Promise((ok) => setTimeout(ok, nghi(n)));
    }
  }
}

// [2026-11-30 05:45 PM Johnny Chu - Chu Hoàng Anh] HOTFIX-TEST — CSDL TRỐNG riêng của worktree cho test tự dựng lược đồ (migrate, nen-tang, roles): trước đây các test này DROP SCHEMA public
//   ngay trên CSDL quản trị chung (TEST_DATABASE_URL, thường là /postgres) ⇒ hai lane chạy cùng lúc tạo cùng bảng trong cùng CSDL ⇒ "duplicate key … pg_type_typname_nsp_index" (chập chờn).
/** Tạo CSDL TRỐNG `name` của worktree này (xoá nếu còn), không áp migration. Trả URL; không có máy chủ thử ⇒ undefined. */
export async function csdlTrong(logical) {
  if (!base) return undefined;
  const name = tenCsdlRieng(logical); // [2026-12-30 12:12 AM Johnny Chu - Chu Hoàng Anh] OB-L3 — L-292: riêng tiến trình
  const admin = new pg.Client({ connectionString: base });
  await admin.connect();
  try { await quetCu(admin, logical); await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`); await taoCsdl(admin, name); henXoa(name); } finally { await admin.end(); }
  const u = new URL(base); u.pathname = `/${name}`;
  return u.toString();
}

// [2026-12-29 10:01 AM Johnny Chu - Chu Hoàng Anh] OB-L2-OCAPP — test lõi chạy dưới VAI ỨNG DỤNG theo mặc định (RLS thật, như bản cài thật): chủ CSDL / superuser vượt RLS nên lỗi thiếu gắn đơn vị
//   không lộ ra. Test thật sự cần vai chủ phải KHAI: process.env.BIZCITY_TEST_VAI = 'chu' trước csdlMoi (và không đặt DB_SET_ROLE).
/** Giá trị BIZCITY_TEST_VAI cho test cần chạy bằng vai chủ CSDL (vượt RLS). */
export const VAI_CHU = 'chu';
/** Đặt vai chạy cho test: mặc định DB_SET_ROLE=oc_app; BIZCITY_TEST_VAI='chu' ⇒ không đặt (vai chủ). Khai mâu thuẫn / giá trị lạ ⇒ ném. Trả vai (null = chủ). */
export function datVaiChay(e = process.env) {
  const khai = e.BIZCITY_TEST_VAI;
  if (khai === VAI_CHU) {
    if (e.DB_SET_ROLE) throw new Error(`BIZCITY_TEST_VAI=chu nhưng DB_SET_ROLE=${e.DB_SET_ROLE}: khai mâu thuẫn — test cần vai chủ thì bỏ DB_SET_ROLE.`);
    return null;
  }
  if (khai !== undefined && khai !== '') throw new Error(`BIZCITY_TEST_VAI='${khai}' không hợp lệ: chỉ nhận '${VAI_CHU}' (chạy bằng vai chủ CSDL); bỏ trống = vai ứng dụng oc_app.`);
  if (!e.DB_SET_ROLE) e.DB_SET_ROLE = 'oc_app';
  return e.DB_SET_ROLE;
}
/** Cổng: cấu hình lõi đã nạp phải chạy đúng vai đã khai. Không vai mà không khai 'chu' ⇒ test lặng lẽ vượt RLS ⇒ ném. */
export function kiemVaiDaNap(daNap, e = process.env) {
  if (e.BIZCITY_TEST_VAI === VAI_CHU) {
    if (daNap) throw new Error(`BIZCITY_TEST_VAI=chu nhưng cấu hình lõi đã nạp DB_SET_ROLE=${daNap}.`);
    return;
  }
  if (!daNap) throw new Error(`Test chạy bằng vai CHỦ CSDL (không DB_SET_ROLE, vượt RLS) mà không khai. Test cần vai chủ: đặt process.env.BIZCITY_TEST_VAI = 'chu' trước csdlMoi; còn lại để csdlMoi đặt DB_SET_ROLE=oc_app.`);
  if (daNap !== e.DB_SET_ROLE) throw new Error(`Cấu hình lõi đã nạp DB_SET_ROLE=${daNap}, khác vai khai lúc csdlMoi (${e.DB_SET_ROLE}).`);
}

let envChecked = false; // TEST-ENV-ORDER: chỉ kiểm ở lần csdlMoi đầu của tiến trình
/** Tạo CSDL mới `name` (xoá nếu còn từ lần trước), áp migration lõi, đặt DATABASE_URL. Trả URL; không có máy chủ thử ⇒ undefined. */
export async function csdlMoi(logical) {
  const name = tenCsdlRieng(logical); // [2026-12-30 12:12 AM Johnny Chu - Chu Hoàng Anh] OB-L3 — L-292: riêng tiến trình
  process.env.NODE_ENV = 'test';
  process.env.OTEL_SDK_DISABLED = 'true';
  datVaiChay(); // [2026-12-29 10:01 AM Johnny Chu - Chu Hoàng Anh] OB-L2-OCAPP — vai mặc định oc_app TRƯỚC khi mã dist đọc cấu hình
  if (!base) { process.env.DATABASE_URL ??= 'postgres://x@localhost/x'; return undefined; }
  const admin = new pg.Client({ connectionString: base });
  await admin.connect();
  try {
    await quetCu(admin, logical);
    await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    await taoCsdl(admin, name);
    henXoa(name);
    // Vai ứng dụng (không phải chủ bảng) để RLS có hiệu lực. Lõi không cấp quyền cho vai của app (R-PLAT-1) — app tự cấp; ở đây làm thay app.
    // [2026-11-30 05:46 PM Johnny Chu - Chu Hoàng Anh] HOTFIX-TEST — vai là của cả MÁY CHỦ: hai lane bắt đầu một tệp test cùng lúc đều qua IF NOT EXISTS rồi một bên
    //   lỗi trùng vai (23505 / 42710) ⇒ tệp hỏng lúc nạp, không có dòng lỗi (chập chờn). Trùng = đã có ⇒ bỏ qua.
    await admin.query(`DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'oc_app') THEN CREATE ROLE oc_app NOLOGIN; END IF; END $$`).catch((e) => { if (e.code !== '23505' && e.code !== '42710') throw e; });
  } finally { await admin.end(); }
  const u = new URL(base); u.pathname = `/${name}`;
  const url = u.toString();
  process.env.DATABASE_URL = url;
  // [2026-12-05 02:17 PM Johnny Chu - Chu Hoàng Anh] TEST-ENV-ORDER (LOI-DA-GAP L-159) — lõi đọc DATABASE_URL MỘT LẦN lúc nạp config/env. Tệp test import mã dist
  //   TRƯỚC csdlMoi ⇒ env đã gắn vào giá trị mặc định (postgres://ketoan:…@localhost:5434/ketoan = CSDL dev của open-ketoan trên máy dev) và mọi truy vấn qua
  //   `db` đi vào đó, không vào CSDL thử (gặp: about.test.mjs). Lần gọi ĐẦU trong tiến trình: env phải trỏ đúng CSDL vừa tạo, không thì dừng ngay, nêu cách sửa.
  //   (Lần gọi sau: các test nhiều bản cài cố ý dùng nhiều CSDL qua chuỗi kết nối tường minh — không kiểm.)
  if (!envChecked) {
    envChecked = true;
    const { env } = await import('../dist/config/env.js');
    if (env.DATABASE_URL !== url) {
      throw new Error(`csdlMoi('${logical}'): cấu hình lõi đã nạp TRƯỚC khi dựng CSDL thử — env.DATABASE_URL = ${env.DATABASE_URL.replace(/\/\/([^:@/]*):[^@/]*@/, '//$1:***@')}, không phải ${name}. `
        + 'Truy vấn qua `db` sẽ đi vào CSDL đó (có thể là CSDL dev / bản cài thật). Sửa: gọi csdlMoi(...) TRƯỚC mọi import ../dist/… trong tệp test.');
    }
    kiemVaiDaNap(env.DB_SET_ROLE); // [2026-12-29 10:01 AM Johnny Chu - Chu Hoàng Anh] OB-L2-OCAPP — cổng vai chạy: không lặng lẽ chạy bằng vai chủ
  }
  const { runMigrations } = await import('../dist/db/migrate.js');
  const { PLATFORM_MIGRATIONS_DIR } = await import('../dist/db/paths.js');
  await runMigrations(() => {}, { connectionString: url, sources: [{ name: 'core', dir: PLATFORM_MIGRATIONS_DIR }] });
  const c = new pg.Client({ connectionString: url }); await c.connect();
  // [2026-12-19 03:24 PM Johnny Chu - Chu Hoàng Anh] PERF-PS01-R — thêm EXECUTE mọi hàm như RUNTIME_ROLE_GRANTS của bản thật (ADR-0013): 0027 thu EXECUTE của PUBLIC trên bizcity_refresh_stats.
  try { await c.query('GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO oc_app; GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO oc_app; GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO oc_app'); } finally { await c.end(); }
  return url;
}

/** Thêm một đơn vị, trả id dạng chuỗi. */
export async function themDonVi(url, code) {
  const c = new pg.Client({ connectionString: url }); await c.connect();
  try {
    const r = await c.query('INSERT INTO tenants (id, code, name) VALUES ((SELECT coalesce(max(id), 0) + 1 FROM tenants), $1, $1) RETURNING id', [code]);
    return String(r.rows[0].id);
  } finally { await c.end(); }
}

/** Ngữ cảnh người gọi tối thiểu cho runAction. */
export const nguoi = (tenantId, id, ...perms) => ({ tenantId, actor: `user:${id}`, actorName: `Người ${id}`, kind: 'user', role: null, permissions: new Set(perms) });

/** Mã lỗi của một lời gọi (OK nếu không lỗi). */
export async function ma(p) { try { await p; return 'OK'; } catch (e) { return e?.code ?? (e?.issues ? 'ZOD' : e?.message); } }

// [2026-12-29 04:40 AM Johnny Chu - Chu Hoàng Anh] OB-L2-OCAPP — gọi lõi trực tiếp (ngoài runAction) trong MỘT giao dịch gắn đơn vị `tenantId`, như runAction gắn đơn vị của auth
//   (core/actions.ts:585, SI-01) và dispatcher gắn đơn vị của sự kiện. Dưới DB_SET_ROLE=oc_app RLS đóng khi chưa gắn đơn vị (0039) — không bao giờ mở phạm vi hệ thống.
/** Chạy `fn(trx)` trong giao dịch của `db` với RLS gắn vào `tenantId`. */
export async function trongDonVi(db, tenantId, fn) {
  const { withKnownTenant } = await import('../dist/core/security/tenant-bind.js');
  return db.transaction().execute((trx) => withKnownTenant(trx, String(tenantId), () => fn(trx)));
}
