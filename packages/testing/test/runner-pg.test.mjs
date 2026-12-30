// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-13 02:30 PM Johnny Chu - Chu Hoàng Anh] PHASE-007 ATR-AT-03/04/05 — cách ly trên PostgreSQL THẬT: mỗi mẻ một CSDL, hai lượt đồng thời không đụng nhau, dọn đúng thứ của mình
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import pg from 'pg';

const ADMIN = process.env.TEST_DATABASE_URL;
const skip = ADMIN ? false : 'TEST_DATABASE_URL is not set';
const BIN = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'bizcity-test.mjs');
const PG = pathToFileURL(createRequire(import.meta.url).resolve('pg')).href;
const TMP = mkdtempSync(path.join(tmpdir(), 'atr-pg-'));
const KEEP = 'atr_keep_test';
const ROLE = 'atr_fixed_role';

async function sql(text) {
  const c = new pg.Client({ connectionString: ADMIN }); await c.connect();
  try { return (await c.query(text)).rows; } finally { await c.end(); }
}
const databases = async () => (await sql('SELECT datname FROM pg_database WHERE NOT datistemplate ORDER BY 1')).map((r) => r.datname);
// [2026-12-30 12:55 AM Johnny Chu - Chu Hoàng Anh] OB-L3 — L-293: so DANH SÁCH CSDL CỦA CẢ MÁY CHỦ trước / sau thì đỏ khi lane khác (hay tệp test khác) tạo / xoá CSDL
//   cùng lúc (gặp: `oc_t_about_<worktree khác>` xuất hiện giữa lượt). Nay hỏi đúng hai câu, chỉ trên thứ của test này:
//   (a) không còn CSDL nào mang dấu của lượt vừa chạy (`r<6 hex cuối của run_id>b<số mẻ>`, cách isolate.ts đặt tên) ⇒ không mồ côi;
//   (b) các CSDL MỒI có tên giống CSDL của mẻ (cùng tiền tố, khác dấu) và CSDL giữ lại vẫn còn ⇒ không xoá nhầm CSDL lạ.
const DECOYS = [KEEP, 'atr_test_r000000b1', 'atr_test_r000000b1_ctl', 'items_r000000b1'];
const ownedByRun = (id) => { const t = `r${id.slice(-6)}b\\d+`; return (n) => new RegExp(`(^|_)${t}(_|$)`).test(n); };
async function assertScoped(ids) {
  for (const id of ids) assert.match(id ?? '', /^\S+$/, 'lượt phải in run_id để kiểm dọn');
  const all = await databases();
  assert.deepEqual(all.filter((n) => ids.some((id) => ownedByRun(id)(n))), [], 'không còn CSDL mang dấu của lượt (mồ côi)');
  assert.deepEqual(DECOYS.filter((n) => !all.includes(n)), [], 'CSDL mồi / CSDL giữ lại không bị xoá');
}
// [2026-12-30 02:20 AM Johnny Chu - Chu Hoàng Anh] OB-L2 — L-293 as standing proof: while the runner works, a loop keeps creating / dropping foreign databases
//   named like other test files' (`oc_t_console_<hash>_p<pid>_…`, `oc_t_console_browser_…`), one of them ending like a batch mark (`…_r000000b1`).
//   The run-scoped check (assertScoped) must ignore them; a whole-server before / after comparison (the check before #1230) goes red at once.
const FOREIGN = (n) => (n % 2 ? `oc_t_console_browser_${n}_r000000b1` : `oc_t_console_${process.pid.toString(16)}_p${process.pid}_${n}`);
function churn() {
  let stop = false, made = 0; const live = [];
  const loop = (async () => {
    while (!stop) {
      const d = FOREIGN(made++); await sql(`CREATE DATABASE ${d}`); live.push(d);
      if (live.length > 2) await sql(`DROP DATABASE IF EXISTS ${live.shift()} WITH (FORCE)`);
      await new Promise((ok) => setTimeout(ok, 250));
    }
  })();
  return async () => { stop = true; await loop; for (const d of live) await sql(`DROP DATABASE IF EXISTS ${d} WITH (FORCE)`); return made; };
}
before(async () => { if (!skip) { for (const d of DECOYS) { await sql(`DROP DATABASE IF EXISTS ${d}`); await sql(`CREATE DATABASE ${d}`); } await sql(`DROP ROLE IF EXISTS ${ROLE}`); } });
after(async () => { if (!skip) for (const d of DECOYS) await sql(`DROP DATABASE IF EXISTS ${d}`); rmSync(TMP, { recursive: true, force: true }); });

// mỗi tệp: CSDL của mẻ phải RỖNG lúc vào; tự tạo thêm một CSDL dẫn xuất (kiểu test site của app) và một CSDL kiểu freshDb rồi bỏ lại
const own = (name) => `import { test } from 'node:test';
import assert from 'node:assert/strict';
import pg from ${JSON.stringify(PG)};
test('${name}', async () => {
  const url = new URL(process.env.DATABASE_URL);
  assert.match(url.pathname, /_test_r[0-9a-f]{6}b\\d+$/);
  const c = new pg.Client({ connectionString: process.env.DATABASE_URL }); await c.connect();
  await c.query('CREATE TABLE marker (v text)');
  await c.query("INSERT INTO marker VALUES ('${name}')");
  assert.equal((await c.query('SELECT count(*)::int AS n FROM marker')).rows[0].n, 1);
  await c.query('CREATE DATABASE ' + url.pathname.slice(1) + '_ctl');
  await c.query('CREATE DATABASE items_' + process.env.TEST_DB_SUFFIX);
  await c.end();
});
`;
// đụng tài nguyên chung cả cụm: một vai tên cố định
const serial = `import { test } from 'node:test';
import pg from ${JSON.stringify(PG)};
test('vai cố định', async () => {
  const c = new pg.Client({ connectionString: process.env.DATABASE_URL }); await c.connect();
  await c.query('CREATE ROLE ${ROLE} NOLOGIN');
  await new Promise((ok) => setTimeout(ok, 1500));
  await c.query('DROP ROLE ${ROLE}');
  await c.end();
});
`;

let seq = 0;
function repo() {
  const dir = path.join(TMP, `repo-${++seq}`);
  mkdirSync(path.join(dir, 'test'), { recursive: true });
  for (const n of ['a', 'b', 'c', 'd']) writeFileSync(path.join(dir, 'test', `${n}.test.mjs`), own(n));
  writeFileSync(path.join(dir, 'test', 'z-cluster.test.mjs'), serial);
  writeFileSync(path.join(dir, 'bizcity.test.json'), JSON.stringify({
    repo: 'fixture-app', runner: 'node-test', suffix: ['.test.mjs'], serial: ['test/z-'], warmup: true,
    // máy CSDL test do người chạy chỉ định bằng TEST_DATABASE_URL: khai đúng máy đó (localhost trên CI, tên dịch vụ trong container)
    database: { env: 'DATABASE_URL', prefix: 'atr_test', connectionsPerWorker: 3, allowHosts: ADMIN ? [new URL(ADMIN).hostname] : [] }, memoryMbPerWorker: 256,
  }));
  for (const args of [['init', '-q'], ['add', '.'], ['-c', 'user.name=t', '-c', 'user.email=t@test.invalid', 'commit', '-qm', 'x']]) assert.equal(spawnSync('git', ['-C', dir, ...args]).status, 0);
  return { dir, root: path.join(TMP, `evidence-${seq}`) };
}

function cli(r, workers) {
  const env = { ...process.env, DATABASE_URL: 'postgres://nobody:x@localhost:1/production' };
  delete env.NODE_TEST_CONTEXT;
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [BIN, 'run', '--workers', String(workers), '--config', path.join(r.dir, 'bizcity.test.json'), '--root', r.root], { env });
    let out = '';
    child.stdout.on('data', (d) => { out += d; }); child.stderr.on('data', (d) => { out += d; });
    child.on('close', (code) => resolve({ code, out, id: /run_id (\S+)/.exec(out)?.[1] }));
  });
}
const counts = (r, id) => JSON.parse(readFileSync(path.join(r.root, 'runs', id, 'manifest.json'), 'utf8')).counts;

test('1 / 2 / 4 worker trên PostgreSQL thật: cùng kết quả, không CSDL mồ côi, không đụng CSDL lạ', { skip, timeout: 300_000 }, async () => {
  const r = repo();
  const seen = []; const ids = [];
  const stopChurn = churn(); let foreign = 0;
  try {
    for (const workers of [1, 2, 4]) {
      const run = await cli(r, workers);
      assert.equal(run.code, 0, run.out);
      assert.match(run.out, /PASS \(full\) · files 5\/5/);
      seen.push(counts(r, run.id)); ids.push(run.id);
    }
    assert.deepEqual(seen[1], seen[0]);
    assert.deepEqual(seen[2], seen[0]);
    await assertScoped(ids); // checked while foreign databases still exist
  } finally { foreign = await stopChurn(); }
  assert.ok(foreign >= 4, `foreign databases were created / dropped during the runs (${foreign})`);
});

test('hai lượt đồng thời cùng một máy chủ: không xoá / đọc CSDL của nhau; mẻ độc quyền xếp hàng theo khoá máy chủ', { skip, timeout: 300_000 }, async () => {
  const [one, two] = [repo(), repo()];
  const stopChurn = churn(); let foreign = 0;
  try {
    const [a, b] = await Promise.all([cli(one, 2), cli(two, 2)]);
    assert.equal(a.code, 0, a.out);
    assert.equal(b.code, 0, b.out);
    assert.notEqual(a.id, b.id);
    await assertScoped([a.id, b.id]); // checked while foreign databases still exist
  } finally { foreign = await stopChurn(); }
  assert.ok(foreign >= 4, `foreign databases were created / dropped during the runs (${foreign})`);
});

test('mẻ treo quá giờ: không PASS, CSDL của mẻ vẫn được dọn, bằng chứng không chứa mật khẩu', { skip, timeout: 120_000 }, async () => {
  const r = repo();
  writeFileSync(path.join(r.dir, 'test', 'a.test.mjs'), "import { test } from 'node:test';\ntest('treo', async () => { await new Promise((ok) => setTimeout(ok, 30_000)); });\n");
  const cfg = path.join(r.dir, 'bizcity.test.json');
  writeFileSync(cfg, JSON.stringify({ ...JSON.parse(readFileSync(cfg, 'utf8')), timeoutMs: 3000 }));
  const stopChurn = churn(); let foreign = 0; let run;
  try {
    run = await cli(r, 2);
    assert.equal(run.code, 1, run.out);
    assert.match(run.out, /BATCH_TIMEOUT/);
    await assertScoped([run.id]); // checked while foreign databases still exist
  } finally { foreign = await stopChurn(); }
  assert.ok(foreign >= 4, `foreign databases were created / dropped during the run (${foreign})`);
  const password = new URL(ADMIN).password;
  const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
  for (const file of walk(r.root)) assert.equal(readFileSync(file, 'utf8').includes(`:${password}@`), false, file);
});

// [2026-12-13 07:10 PM Johnny Chu - Chu Hoàng Anh] PHASE-007 ATR-02 — lệnh clean: CSDL mồ côi của lượt bị giết cứng
test('clean: chỉ xoá CSDL mang mã của lượt đó, giữ CSDL đang có kết nối', { skip }, async () => {
  const r = repo();
  const id = '20260101T000000000Z-00000000000000ab';
  const mine = ['atr_test_r0000abb1', 'atr_test_r0000abb12_ctl'];
  const other = 'atr_test_r0000acb1';
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  const held = new URL(ADMIN);
  held.pathname = `/${mine[1]}`;
  const holder = new pg.Client({ connectionString: held.href });
  const clean = () => spawnSync(process.execPath, [BIN, 'clean', '--run-id', id, '--config', path.join(r.dir, 'bizcity.test.json')], { env: process.env, encoding: 'utf8' });
  const left = async () => (await admin.query('SELECT datname FROM pg_database WHERE datname = ANY($1) ORDER BY 1', [[...mine, other]])).rows.map((x) => x.datname);
  try {
    for (const n of [...mine, other]) await admin.query(`CREATE DATABASE ${n}`);
    await holder.connect();
    const first = clean();
    assert.equal(first.status, 1, first.stdout + first.stderr);
    assert.match(first.stdout, /kept \(still in use\): atr_test_r0000abb12_ctl/);
    assert.deepEqual(await left(), [mine[1], other].sort());
    await holder.end();
    assert.equal(clean().status, 0);
    assert.deepEqual(await left(), [other]);
  } finally {
    await holder.end().catch(() => {});
    for (const n of [...mine, other]) await admin.query(`DROP DATABASE IF EXISTS ${n} WITH (FORCE)`);
    await admin.end();
  }
});
