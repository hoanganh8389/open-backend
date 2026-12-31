// [2026-12-29 03:29 AM Johnny Chu - Chu Hoàng Anh] OB-L3 — cổng trước merge tools/kiem-truoc-merge.mjs: bắt máy kiểm in "KHÔNG ĐẠT" / "FAIL" mà thoát 0
//   (chuỗi `&&` cũ của test:chuoi cho qua — đỏ trước), không nhầm "0 FAIL" là lỗi, SKIP khi thiếu bizcity-platform không phải ĐẠT (--strict ⇒ hỏng).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const TOOL = fileURLToPath(new URL('../../../tools/kiem-truoc-merge.mjs', import.meta.url));
const { lyDoTrongChu } = await import(new URL('../../../tools/kiem-truoc-merge.mjs', import.meta.url).href);

/** Dựng thư mục giả: mỗi máy kiểm là một tệp .mjs in `chu` rồi thoát `ma`. */
function dung(mays) {
  const dir = mkdtempSync(path.join(tmpdir(), 'kiem-tm-'));
  const ds = mays.map((m, i) => {
    writeFileSync(path.join(dir, `may${i}.mjs`), `console.log(${JSON.stringify(m.chu)}); process.exit(${m.ma ?? 0});\n`);
    return { ten: m.ten ?? `may${i}`, tep: `may${i}.mjs`, ...(m.extra ?? {}) };
  });
  writeFileSync(path.join(dir, 'ds.json'), JSON.stringify(ds));
  return { dir, ds: path.join(dir, 'ds.json') };
}
const chayCong = (ds, ...doi) => spawnSync(process.execPath, [TOOL, '--danh-sach', ds, ...doi], { encoding: 'utf8', env: { ...process.env, BIZCITY_PLATFORM_DIR: path.join(tmpdir(), 'khong-co-nen-' + process.pid) } });

test('đỏ trước: máy kiểm in KHÔNG ĐẠT mà thoát 0 lọt chuỗi && cũ, cổng mới bắt', () => {
  const { dir, ds } = dung([{ chu: 'kiem-x: mới 1 — KHÔNG ĐẠT', ma: 0 }]);
  const cu = spawnSync(process.execPath, [path.join(dir, 'may0.mjs')], { encoding: 'utf8' });
  assert.equal(cu.status, 0, 'chuỗi && cũ chỉ nhìn mã thoát ⇒ cho qua (đây là lỗi cần chặn)');
  const r = chayCong(ds);
  assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /KHÔNG ĐẠT · \d+ ms · in "KHÔNG ĐẠT"/);
  assert.match(r.stdout, /— KHÔNG ĐẠT$/m);
});

test('FAIL đếm 0 không phải lỗi; 1 FAIL, 10 FAIL, BỊ CHẶN, thoát ≠ 0 là lỗi', () => {
  assert.equal(lyDoTrongChu('7 PASS · 0 FAIL · 9 SKIP — ĐẠT'), null);
  assert.equal(lyDoTrongChu('RESULT: PASS'), null);
  assert.equal(lyDoTrongChu('6 PASS · 1 FAIL'), 'in "FAIL"');
  assert.equal(lyDoTrongChu('10 FAIL'), 'in "FAIL"');
  assert.equal(lyDoTrongChu('RESULT: FAIL'), 'in "FAIL"');
  assert.equal(lyDoTrongChu('mới 0 — BỊ CHẶN'), 'in "BỊ CHẶN"');
  const { ds } = dung([{ chu: '7 PASS · 0 FAIL — ĐẠT' }, { chu: 'im lặng', ma: 1 }]);
  const r = chayCong(ds);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /✓ may0 .*ĐẠT/);
  assert.match(r.stdout, /✗ may1 .*thoát 1/);
});

test('mọi máy kiểm đạt ⇒ thoát 0; mức "bao" hỏng chỉ in, không chặn', () => {
  const { ds } = dung([{ chu: 'ok — ĐẠT' }, { chu: 'mới 2 — KHÔNG ĐẠT', extra: { muc: 'bao', ghiChu: 'chưa cho chặn' } }]);
  const r = chayCong(ds);
  assert.equal(r.status, 0, r.stdout);
  assert.match(r.stdout, /KHÔNG ĐẠT \(báo, không chặn\).*chưa cho chặn/);
  assert.match(r.stdout, /FAIL chặn 0 · SKIP 0 · PASS 1 · báo hỏng 1 — ĐẠT/);
});

test('thiếu bizcity-platform ⇒ SKIP (không tính đạt); --strict ⇒ hỏng; --nhom lọc nhóm', () => {
  const { ds } = dung([{ chu: 'ok' }, { chu: 'ok', extra: { canNen: true } }, { chu: 'KHÔNG ĐẠT', extra: { nhom: 'sau' } }]);
  const truoc = chayCong(ds, '--nhom', 'truoc');
  assert.equal(truoc.status, 0, truoc.stdout);
  assert.match(truoc.stdout, /FAIL chặn 0 · SKIP 1 · PASS 1/);
  assert.doesNotMatch(truoc.stdout, /may2/);
  assert.equal(chayCong(ds, '--nhom', 'truoc', '--strict').status, 1);
  assert.equal(chayCong(ds, '--nhom', 'sau').status, 1);
  assert.equal(chayCong(ds, '--nhom', 'sai').status, 2);
});

test('bộ phân tích chưa cài (depcruise: missing) ⇒ SKIP, không ĐẠT', () => {
  const nen = mkdtempSync(path.join(tmpdir(), 'nen-'));
  const { ds } = dung([{ chu: 'R-STD-LCQ-8: depcruise: missing — chưa cài\nmới 0 — BỊ CHẶN', ma: 1, extra: { canNen: true, muc: 'bao' } }]);
  const r = spawnSync(process.execPath, [TOOL, '--danh-sach', ds], { encoding: 'utf8', env: { ...process.env, BIZCITY_PLATFORM_DIR: nen } });
  assert.equal(r.status, 0, r.stdout);
  assert.match(r.stdout, /· may0 .*SKIP.*npm ci/);
  assert.match(r.stdout, /FAIL chặn 0 · SKIP 1 · PASS 0/);
});

// [2026-12-29 04:14 AM Johnny Chu - Chu Hoàng Anh] OB-L3 — kiem-i18n chặn (OB-L0 sau #1146): mức chặn, cần bizcity-platform (thiếu ⇒ SKIP)
test('kiem-i18n ở mức chặn và cần bizcity-platform (thiếu ⇒ SKIP, không ĐẠT)', async () => {
  const { DANH_SACH } = await import(new URL('../../../tools/kiem-truoc-merge.mjs', import.meta.url).href);
  const m = DANH_SACH.find((x) => x.ten === 'kiem-i18n --check');
  assert.ok(m && (m.muc ?? 'chan') === 'chan' && m.canNen === true, JSON.stringify(m));
});

// [2026-12-30 12:30 AM Johnny Chu - Chu Hoàng Anh] OB-L1 — #1193 đổi tệp của minimal-app + personal-assets mà không ghi lại digest (TPL-4); cổng không có
//   máy kiểm khuôn nên không thấy. Nay cổng chạy `opensilk-template list` ở mức chặn: một khuôn sửa tệp mà không `digest --write` ⇒ thoát 1.
test('khuôn đổi tệp mà không ghi lại digest ⇒ máy kiểm khuôn của cổng thoát 1 (TPL-4); khuôn trong repo ⇒ 0', async () => {
  const { cpSync, readFileSync: rf, rmSync } = await import('node:fs');
  const { DANH_SACH } = await import(new URL('../../../tools/kiem-truoc-merge.mjs', import.meta.url).href);
  const m = DANH_SACH.find((x) => x.ten === 'opensilk-template list');
  assert.ok(m && (m.muc ?? 'chan') === 'chan' && !m.canNen && m.nhom === undefined, JSON.stringify(m));
  const run = (env = {}) => spawnSync(process.execPath, [m.tep, ...(m.doi ?? [])], { encoding: 'utf8', env: { ...process.env, ...env }, timeout: 60_000 });
  assert.equal(run().status, 0, 'khuôn trong repo khớp digest');
  const reg = mkdtempSync(path.join(tmpdir(), 'kiem-tm-khuon-'));
  try {
    const root = fileURLToPath(new URL('../../..', import.meta.url));
    const copy = path.join(reg, 'minimal-app-sua');
    cpSync(path.join(root, 'templates', 'minimal-app'), copy, { recursive: true, filter: (s) => !s.includes('node_modules') });
    writeFileSync(path.join(copy, 'run.mjs'), `${rf(path.join(copy, 'run.mjs'), 'utf8')}\n// đổi một dòng, không ghi lại digest\n`);
    const r = run({ OPENSILK_TEMPLATES: reg });
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.match(r.stdout + r.stderr, /TPL-4/);
  } finally { rmSync(reg, { recursive: true, force: true }); }
});

// [2026-12-30 07:03 PM Johnny Chu - Chu Hoàng Anh] OB-L2 L-299 — đỏ trước / xanh sau cho máy kiểm dấu xung đột. Dấu được ghép bằng chuỗi để chính tệp này
//   không có dòng nào bắt đầu bằng dấu (nó cũng là tệp được git theo dõi).
const M = { open: '<'.repeat(7), mid: '='.repeat(7), close: '>'.repeat(7) };
test('L-299: dấu xung đột trong CHANGELOG.md của một nhánh ⇒ cổng KHÔNG ĐẠT (FAIL chặn 1); nhánh sạch ⇒ ĐẠT; tiêu đề setext "=======" không phải dấu', async () => {
  const { rmSync } = await import('node:fs');
  const K = await import(new URL('../../../tools/kiem-dau-xung-dot.mjs', import.meta.url).href);
  const { DANH_SACH } = await import(new URL('../../../tools/kiem-truoc-merge.mjs', import.meta.url).href);
  const m = DANH_SACH.find((x) => x.ten === 'kiem-dau-xung-dot');
  assert.ok(m && (m.muc ?? 'chan') === 'chan' && !m.canNen && m.nhom === undefined, JSON.stringify(m));
  assert.deepEqual(K.EXCLUDE, {}, 'no fixture holds markers on purpose today; adding one needs its reason here');
  assert.deepEqual(K.markersIn('Title\n' + M.mid + '\ntext'), [], 'a setext heading is not a marker');
  assert.deepEqual(K.markersIn('a\n' + M.open + ' HEAD\nx\n' + M.mid + '\ny\n' + M.close + ' origin/main\n').map((x) => x.line), [2, 4, 6]);
  const repo = mkdtempSync(path.join(tmpdir(), 'kiem-dxd-'));
  try {
    const g = (...a) => spawnSync('git', ['-C', repo, ...a], { encoding: 'utf8' });
    g('init', '-q'); g('config', 'user.email', 't@t'); g('config', 'user.name', 't');
    const changelog = (body) => '# Changelog\n\n## [Chưa phát hành]\n\n' + body;
    writeFileSync(path.join(repo, 'CHANGELOG.md'), changelog('- one\n'));
    writeFileSync(path.join(repo, 'logo.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 1]));
    g('add', '-A'); g('commit', '-qm', 'clean');
    const ds = path.join(repo, '..', path.basename(repo) + '-ds.json');
    writeFileSync(ds, JSON.stringify([{ ten: m.ten, tep: m.tep, doi: ['--root', repo] }]));
    let r = chayCong(ds);
    assert.equal(r.status, 0, r.stdout); assert.match(r.stdout, /FAIL chặn 0/);
    writeFileSync(path.join(repo, 'CHANGELOG.md'), changelog(M.open + ' HEAD\n- mine\n' + M.mid + '\n- theirs\n' + M.close + ' origin/main\n'));
    g('commit', '-qam', 'merge left markers');
    r = chayCong(ds);
    assert.equal(r.status, 1, r.stdout);
    assert.match(r.stdout, /FAIL chặn 1/);
    assert.match(r.stdout, /CHANGELOG\.md:5: conflict marker/);
    rmSync(ds, { force: true });
  } finally { rmSync(repo, { recursive: true, force: true }); }
});

// [2026-12-30 07:35 PM Johnny Chu - Chu Hoàng Anh] OB-L3 — L-301 (bắt rẻ của L-300): #1244 gọi `migrationConsoleActions(o, S)` trong mảng actions của createServer ⇒ server thứ hai trong một
//   tiến trình ném "Trùng mã action", main đỏ ở ob08-console, cổng vẫn ĐẠT (không có test CSDL). (1) máy kiểm tĩnh bắt dạng đó; (2) máy kiểm CSDL: không có
//   TEST_DATABASE_URL ⇒ SKIP kèm lý do (không bao giờ ĐẠT), thoát 3 ⇒ SKIP, thoát 0 ⇒ ĐẠT, thoát 1 ⇒ chặn.
test('L-301 (1): factory *Actions( trong mảng actions ⇒ KHÔNG ĐẠT; hằng trải ra ⇒ ĐẠT; danh sách cho phép có lý do và tự kiểm thân hàm', async () => {
  const K = await import(new URL('../../../tools/kiem-action-mot-lan.mjs', import.meta.url).href);
  const red = `const actions = [a, ...(opts.console ? (await import('x')).migrationConsoleActions({ profile }, S).filter((a) => !own.has(a.id)) : [])];`;
  const r = K.kiem(red, new Map());
  assert.equal(r.loi.length, 1);
  assert.match(r.loi[0].ly, /migrationConsoleActions.*Trùng mã action/);
  assert.equal(K.kiem(`const actions = [a, ...M.MIGRATION_CONSOLE_ACTIONS, ...(opts.x ? A.FILE_ACTIONS.filter(f) : [])];`, new Map()).loi.length, 0);
  assert.equal(K.kiem(`// fooActions(\nconst actions = [a, 'barActions(', ...B]; // bazActions(`, new Map()).loi.length, 0, 'chú thích và chuỗi không tính');
  for (const [ten, ly] of K.CHO_PHEP) assert.ok(ly.length > 40, `mục ${ten} phải có lý do`);
  assert.equal(K.kiem(`function fooActions(o) { return [defineAction({ id: 'x' })]; }\nconst actions = [...fooActions(o)];`, new Map([['fooActions', 'x']])).loi.length, 1);
  assert.equal(K.kiem(`const actions = [...fooActions(o)];`, new Map([['fooActions', 'x']])).loi.length, 1, 'mục cho phép mà không còn hàm ⇒ lỗi');
  const st = spawnSync(process.execPath, [fileURLToPath(new URL('../../../tools/kiem-action-mot-lan.mjs', import.meta.url)), '--self-test'], { encoding: 'utf8' });
  assert.equal(st.status, 0, st.stdout);
  const { DANH_SACH } = await import(new URL('../../../tools/kiem-truoc-merge.mjs', import.meta.url).href);
  for (const t of ['kiem-action-mot-lan', 'kiem-action-mot-lan --self-test']) {
    const m = DANH_SACH.find((x) => x.ten === t);
    assert.ok(m && (m.muc ?? 'chan') === 'chan' && !m.canNen && !m.canCsdl, JSON.stringify(m));
  }
});
// [2026-12-31 07:26 PM Johnny Chu - Chu Hoàng Anh] OB-L2 L-343 — the action list built by helpers of `serverActions` (LEAN-SERVER-INDEX): the checker finds the
//   returned list and follows local helpers, so a factory moved into a helper is still caught; the real index.ts passes.
test('L-343: serverActions + hàm phụ — factory trong hàm phụ ⇒ KHÔNG ĐẠT; hàm phụ chỉ trải hằng ⇒ ĐẠT; index.ts thật ĐẠT', async () => {
  const K = await import(new URL('../../../tools/kiem-action-mot-lan.mjs', import.meta.url).href);
  const red = `function consoleList(o) { return [...(await import('x')).migrationConsoleActions({ profile }, S)]; }\nasync function serverActions(o) { return [a, ...await consoleList(o)]; }`;
  const r = K.kiem(red, new Map());
  assert.equal(r.loi.length, 1, JSON.stringify(r.loi));
  assert.match(r.loi[0].ly, /migrationConsoleActions.*consoleList.*Trùng mã action/);
  assert.equal(K.kiem(`function deep(o) { return [...M.fooActions(o)]; }\nfunction mid(o) { return [...deep(o)]; }\nasync function serverActions(o) { return [...mid(o)]; }`, new Map()).loi.length, 1, 'hàm phụ lồng');
  assert.equal(K.kiem(`function helper(o) { return [defineAction({ id: 'x' })]; }\nasync function serverActions(o) { return [...helper(o)]; }`, new Map()).loi.length, 1, 'defineAction trong hàm phụ');
  assert.equal(K.kiem(`function baseList(o, c) { return [c.aboutMetaAction, ...c.MODULE_ACTIONS]; }\nasync function serverActions(o, c) { return [...baseList(o, c), ...(o.actions ?? [])]; }`, new Map()).loi.length, 0);
  const real = spawnSync(process.execPath, [fileURLToPath(new URL('../../../tools/kiem-action-mot-lan.mjs', import.meta.url))], { encoding: 'utf8' });
  assert.equal(real.status, 0, real.stdout);
});


test('L-301 (2): máy kiểm cần CSDL — không có TEST_DATABASE_URL ⇒ SKIP (không ĐẠT, --strict hỏng); thoát 3 ⇒ SKIP; thoát 0 ⇒ ĐẠT; thoát 1 ⇒ chặn', async () => {
  const { ds } = dung([{ chu: 'x: tests 3 · pass 3 — ĐẠT', extra: { canCsdl: true } }, { chu: 'x: SKIP: còn test bị bỏ qua', ma: 3, extra: { canCsdl: true } }, { chu: 'x: fail 2 — KHÔNG ĐẠT', ma: 1, extra: { canCsdl: true } }]);
  const env = { ...process.env, BIZCITY_PLATFORM_DIR: path.join(tmpdir(), 'khong-co-nen-' + process.pid) };
  delete env.TEST_DATABASE_URL;
  const khong = spawnSync(process.execPath, [TOOL, '--danh-sach', ds], { encoding: 'utf8', env });
  assert.equal(khong.status, 0, khong.stdout);
  assert.match(khong.stdout, /· may0 .*SKIP · không có TEST_DATABASE_URL/);
  assert.match(khong.stdout, /FAIL chặn 0 · SKIP 3 · PASS 0/);
  assert.equal(spawnSync(process.execPath, [TOOL, '--danh-sach', ds, '--strict'], { encoding: 'utf8', env }).status, 1);
  const co = spawnSync(process.execPath, [TOOL, '--danh-sach', ds], { encoding: 'utf8', env: { ...env, TEST_DATABASE_URL: 'postgres://gia' } });
  assert.equal(co.status, 1, co.stdout);
  assert.match(co.stdout, /✓ may0 .*ĐẠT/);
  assert.match(co.stdout, /· may1 .*SKIP.*còn test bị bỏ qua/);
  assert.match(co.stdout, /✗ may2 .*thoát 1/);
  assert.match(co.stdout, /FAIL chặn 1 · SKIP 1 · PASS 1/);
  const { DANH_SACH } = await import(new URL('../../../tools/kiem-truoc-merge.mjs', import.meta.url).href);
  const m = DANH_SACH.find((x) => x.ten === 'kiem-console-csdl');
  assert.ok(m && (m.muc ?? 'chan') === 'chan' && m.canCsdl === true && m.nhom === 'sau', JSON.stringify(m));
  const C = await import(new URL('../../../tools/kiem-console-csdl.mjs', import.meta.url).href);
  assert.deepEqual(C.dem('# tests 5\n# pass 4\n# fail 0\n# cancelled 0\n# skipped 1\n# todo 0\n'), { tests: 5, pass: 4, fail: 0, cancelled: 0, skipped: 1, todo: 0 });
  const r = spawnSync(process.execPath, [fileURLToPath(new URL('../../../tools/kiem-console-csdl.mjs', import.meta.url))], { encoding: 'utf8', env });
  assert.equal(r.status, C.MA_SKIP, r.stdout);
  assert.match(r.stdout, /SKIP — không có TEST_DATABASE_URL/);
});

// [2026-12-31 04:03 AM Johnny Chu - Chu Hoàng Anh] OB-L2 LEAN-CODE (a, OB-L0 duyệt) — thiếu node_modules của bộ phân tích ⇒ cổng tự `npm ci` theo lockfile rồi chạy (trước: SKIP mãi, L-322);
//   cài hỏng ⇒ SKIP kèm lý do (không ĐẠT; --strict ⇒ hỏng); đã cài ⇒ không cài lại. Phụ thuộc giả là `file:` (không cần mạng).
/** Thư mục công cụ giả: package.json + lockfile (một phụ thuộc file:), máy kiểm in "ĐẠT" khi đã cài, "dep: missing" khi chưa. */
function dungCongCu(lockHong = false) {
  const dir = mkdtempSync(path.join(tmpdir(), 'kiem-tm-cai-'));
  const tools = path.join(dir, 'tools-gia');
  mkdirSync(path.join(tools, 'dep'), { recursive: true });
  writeFileSync(path.join(tools, 'dep', 'package.json'), JSON.stringify({ name: 'dep', version: '1.0.0' }));
  writeFileSync(path.join(tools, 'package.json'), JSON.stringify({ name: 'tools-gia', private: true, devDependencies: { dep: 'file:./dep' } }));
  const lock = spawnSync('npm install --package-lock-only --offline --no-audit --no-fund', { cwd: tools, shell: true, encoding: 'utf8' });
  assert.equal(lock.status, 0, `${lock.stdout}${lock.stderr}`);
  if (lockHong) writeFileSync(path.join(tools, 'package-lock.json'), '{ hỏng');
  writeFileSync(path.join(dir, 'may.mjs'), `import { existsSync } from 'node:fs';\nconsole.log(existsSync(${JSON.stringify(path.join(tools, 'node_modules', 'dep', 'package.json'))}) ? 'đo xong — ĐẠT' : 'dep: missing');\n`);
  writeFileSync(path.join(dir, 'ds.json'), JSON.stringify([{ ten: 'lean-gia', tep: 'may.mjs', muc: 'bao', caiNpm: 'tools-gia' }]));
  return { tools, ds: path.join(dir, 'ds.json') };
}

test('LEAN-CODE (a): thiếu node_modules ⇒ cổng npm ci theo lockfile rồi chạy (không SKIP); lần sau không cài lại', { timeout: 300_000 }, () => {
  const { tools, ds } = dungCongCu();
  assert.equal(existsSync(path.join(tools, 'node_modules')), false);
  const r = chayCong(ds);
  assert.equal(r.status, 0, r.stdout);
  assert.match(r.stdout, /cài bộ phân tích theo lockfile: npm ci --prefix/);
  assert.match(r.stdout, /✓ lean-gia .*ĐẠT/);
  assert.match(r.stdout, /FAIL chặn 0 · SKIP 0 · PASS 1/);
  assert.ok(existsSync(path.join(tools, 'node_modules', 'dep', 'package.json')), 'đã cài theo lockfile');
  const lai = chayCong(ds);
  assert.doesNotMatch(lai.stdout, /npm ci --prefix/, 'đã có node_modules ⇒ không cài lại');
  assert.match(lai.stdout, /FAIL chặn 0 · SKIP 0 · PASS 1/);
});

test('LEAN-CODE (a): cài hỏng ⇒ SKIP kèm lý do, không ĐẠT; --strict ⇒ hỏng', { timeout: 300_000 }, () => {
  const { ds } = dungCongCu(true);
  const r = chayCong(ds);
  assert.equal(r.status, 0, r.stdout);
  assert.match(r.stdout, /· lean-gia .*SKIP · npm ci hỏng \(thoát \d+\)/);
  assert.match(r.stdout, /FAIL chặn 0 · SKIP 1 · PASS 0/);
  assert.equal(chayCong(ds, '--strict').status, 1);
});

test('LEAN-CODE (a): kiem-lean-code trong danh sách thật tự cài tools/lean-code, vẫn mức báo', async () => {
  const { DANH_SACH } = await import(new URL('../../../tools/kiem-truoc-merge.mjs', import.meta.url).href);
  const m = DANH_SACH.find((x) => x.ten === 'kiem-lean-code --check');
  assert.equal(m?.muc, 'bao', 'chủ chưa cho chặn: KHÔNG ĐẠT chỉ báo');
  assert.equal(path.relative(fileURLToPath(new URL('../../../', import.meta.url)), m.caiNpm).replace(/\\/g, '/'), 'tools/lean-code');
  assert.ok(existsSync(path.join(m.caiNpm, 'package-lock.json')), 'cài theo lockfile đã ghim, không thêm phụ thuộc');
});

// [2026-12-31 03:11 PM Johnny Chu - Chu Hoàng Anh] OB-L2 LEAN-CHANGED (chủ duyệt 2026-12-31) — `kiem-lean-code --changed <gốc>` CHẶN: nợ mới / nợ tăng trong tệp PR đụng ⇒ cổng KHÔNG ĐẠT;
//   quét đủ toàn repo (`--check`) vẫn mức báo (nợ cũ). Gốc = merge-base của HEAD với origin/main (hoặc `--base <ref>`); không xác định được ⇒ SKIP, không bao giờ ĐẠT.
test('LEAN-CHANGED: kiem-lean-code --changed trong danh sách thật ở mức chặn, cần bizcity-platform, tự cài tools/lean-code; --check vẫn mức báo', async () => {
  const { DANH_SACH } = await import(new URL('../../../tools/kiem-truoc-merge.mjs', import.meta.url).href);
  const m = DANH_SACH.find((x) => x.ten === 'kiem-lean-code --changed');
  assert.ok(m, 'đỏ trước: cổng chưa chạy --changed (PR thêm nợ trong tệp nó đụng vẫn ĐẠT)');
  assert.equal(m.muc ?? 'chan', 'chan');
  assert.equal(m.canNen, true);
  assert.deepEqual(m.doi, ['--changed', '{base}']);
  assert.equal(path.relative(fileURLToPath(new URL('../../../', import.meta.url)), m.caiNpm).replace(/\\/g, '/'), 'tools/lean-code');
  assert.equal(DANH_SACH.find((x) => x.ten === 'kiem-lean-code --check')?.muc, 'bao');
});

test('LEAN-CHANGED: {base} thay bằng gốc đã xác định; máy kiểm in KHÔNG ĐẠT ⇒ FAIL chặn 1; gốc không có ⇒ SKIP (không ĐẠT, --strict hỏng)', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'kiem-tm-base-'));
  writeFileSync(path.join(dir, 'may.mjs'), `const b = process.argv[3]; console.log('goc=' + b); console.log(process.env.NO_MOI ? 'mới 0 — ĐẠT' : 'mới 1 — KHÔNG ĐẠT');\n`);
  writeFileSync(path.join(dir, 'ds.json'), JSON.stringify([{ ten: 'lean-doi', tep: 'may.mjs', doi: ['--changed', '{base}'] }]));
  const ds = path.join(dir, 'ds.json');
  const sha = spawnSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8', cwd: fileURLToPath(new URL('../../../', import.meta.url)) }).stdout.trim();
  const hong = chayCong(ds, '--base', 'HEAD');
  assert.equal(hong.status, 1, hong.stdout);
  assert.match(hong.stdout, /✗ lean-doi .*KHÔNG ĐẠT/);
  assert.match(hong.stdout, new RegExp(`goc=${sha}`), 'gốc là sha đã phân giải, không phải chữ {base}');
  assert.match(hong.stdout, /FAIL chặn 1 · SKIP 0 · PASS 0/);
  const khong = chayCong(ds, '--base', 'khong-co-ref-ob-l2-xyz');
  assert.equal(khong.status, 0, khong.stdout);
  assert.match(khong.stdout, /· lean-doi .*SKIP · không xác định được gốc so sánh/);
  assert.equal(chayCong(ds, '--base', 'khong-co-ref-ob-l2-xyz', '--strict').status, 1);
});

test('LEAN-CHANGED: gốc mặc định = merge-base của HEAD với origin/main (main nếu thiếu origin/main)', async () => {
  const { gocSoSanh } = await import(new URL('../../../tools/kiem-truoc-merge.mjs', import.meta.url).href);
  const repo = mkdtempSync(path.join(tmpdir(), 'kiem-tm-goc-'));
  const g = (...a) => { const r = spawnSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', ...a], { cwd: repo, encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); return r.stdout.trim(); };
  g('init', '-q', '-b', 'main'); writeFileSync(path.join(repo, 'a.txt'), '1'); g('add', '-A'); g('commit', '-qm', 'a');
  const goc = g('rev-parse', 'HEAD');
  g('checkout', '-qb', 'nhanh'); writeFileSync(path.join(repo, 'a.txt'), '2'); g('commit', '-qam', 'b');
  g('checkout', '-q', 'main'); writeFileSync(path.join(repo, 'b.txt'), '3'); g('add', '-A'); g('commit', '-qm', 'c'); g('checkout', '-q', 'nhanh');
  assert.equal(gocSoSanh(repo), goc, 'không có origin/main ⇒ merge-base với main');
  assert.equal(gocSoSanh(repo, 'main'), g('rev-parse', 'main'), '--base <ref> ⇒ sha của ref (bộ kiểm so ba chấm base...HEAD)');
  assert.equal(gocSoSanh(repo, 'khong-co'), null);
});
