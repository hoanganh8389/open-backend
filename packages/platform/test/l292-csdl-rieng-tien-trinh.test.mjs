// [2026-12-30 12:14 AM Johnny Chu - Chu Hoàng Anh] OB-L3 — L-292: CSDL thử riêng từng tiến trình (packages/platform/test/_csdl.mjs).
//   (1) Hai tiến trình cùng lúc dựng CẢ HAI cùng một tên logic: cả hai qua, tên khác nhau, đọc được (`<tên>_<worktree>_p<pid>_<4 hex>`).
//       Mã cũ (tên chỉ theo worktree): bản sau DROP … WITH (FORCE) / CREATE ⇒ một bản đỏ ("duplicate key … pg_database_datname_index" hoặc kết nối bị cắt).
//   (2) Thoát bình thường ⇒ CSDL của tiến trình bị xoá.  (3) CSDL của một pid đã chết được lần dựng sau quét bỏ; CSDL có phiên nối thì giữ.
//   (4) pidCuaCsdl thuần: chỉ nhận tên riêng tiến trình của đúng worktree.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { base, skip, HAU_TO, tenCsdl, tenCsdlRieng, pidCuaCsdl, conSong, taoCsdl } from './_csdl.mjs';

const CON = fileURLToPath(new URL('./_l292-con.mjs', import.meta.url));
const chayCon = (logical, giu) => new Promise((ok) => {
  const p = spawn(process.execPath, [CON, logical, String(giu)], { env: process.env, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = ''; let err = '';
  p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { err += d; });
  p.on('close', (code) => { const line = out.trim().split('\n').pop() ?? ''; let r; try { r = JSON.parse(line); } catch { r = { ok: false, message: (line || err).slice(0, 300) }; } ok({ code, ...r }); });
});
const coCsdl = async (names) => {
  const c = new pg.Client({ connectionString: base }); await c.connect();
  try { return (await c.query('SELECT datname FROM pg_database WHERE datname = ANY($1)', [names])).rows.map((r) => r.datname); } finally { await c.end(); }
};

test('L-292 (4): pidCuaCsdl chỉ nhận tên riêng tiến trình của worktree này', () => {
  assert.equal(pidCuaCsdl(tenCsdlRieng('oc_t_a')), process.pid);
  assert.match(tenCsdlRieng('oc_t_a'), new RegExp(`^oc_t_a${HAU_TO ? `_${HAU_TO}` : ''}_p${process.pid}_[0-9a-f]{4}$`));
  assert.equal(pidCuaCsdl(tenCsdl('oc_t_a')), null, 'tên cũ chỉ theo worktree');
  assert.equal(pidCuaCsdl('oc_t_a_zzzzzz_p12_ab12'), null, 'worktree khác');
  assert.equal(pidCuaCsdl('khac_p12_ab12'), null, 'không phải CSDL thử');
  assert.ok(tenCsdlRieng('oc_t_xuat_lich_su_vai_u6b_dai').length <= 63, 'Postgres cắt tên > 63 byte');
});

test('L-292 (1)(2): hai tiến trình cùng một tên logic cùng lúc ⇒ cả hai qua, hai CSDL khác nhau, thoát xong thì xoá', { skip }, async () => {
  const [a, b] = await Promise.all([chayCon('oc_t_l292_dua', 4000), chayCon('oc_t_l292_dua', 4000)]);
  assert.equal(a.ok, true, JSON.stringify(a)); assert.equal(b.ok, true, JSON.stringify(b));
  assert.notEqual(a.name, b.name);
  for (const r of [a, b]) assert.equal(pidCuaCsdl(r.name), r.pid, `${r.name} mang pid của tiến trình tạo nó`);
  assert.deepEqual(await coCsdl([a.name, b.name]), [], 'beforeExit đã xoá CSDL của mỗi tiến trình');
});

test('L-292 (3): CSDL của pid đã chết bị quét; CSDL đang có phiên nối thì giữ', { skip }, async () => {
  let dead = 999_983; while (conSong(dead)) dead -= 2;
  const chet = `${tenCsdl('oc_t_l292_chet')}_p${dead}_de0d`;
  const noi = `${tenCsdl('oc_t_l292_noi')}_p${dead}_de1d`;
  const admin = new pg.Client({ connectionString: base }); await admin.connect();
  let giuNoi;
  try {
    for (const n of [chet, noi]) { await admin.query(`DROP DATABASE IF EXISTS ${n} WITH (FORCE)`); await taoCsdl(admin, n); }
    const u = new URL(base); u.pathname = `/${noi}`; giuNoi = new pg.Client({ connectionString: u.toString() }); await giuNoi.connect();
    assert.equal(pidCuaCsdl(chet), dead);
    const r = await chayCon('oc_t_l292_quet', 0);
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.deepEqual(await coCsdl([chet, noi]), [noi], 'pid chết + không ai nối ⇒ xoá; còn phiên nối ⇒ giữ');
  } finally {
    await giuNoi?.end().catch(() => {});
    for (const n of [chet, noi]) await admin.query(`DROP DATABASE IF EXISTS ${n} WITH (FORCE)`).catch(() => {});
    await admin.end();
  }
});
