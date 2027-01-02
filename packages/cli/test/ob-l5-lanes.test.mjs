// [2027-01-01 06:55 PM Johnny Chu - Chu Hoàng Anh] OB-L5 ONE-SILK-GATE — bước 4 (PHASE-009 · 64, L-400 / L-401): ghim Platform có việc cha / con (bizcity-platform #333, #335).
//   intake.start nhận --parent / --lane / --owner / --module; intake.close ghi biên nhận đóng việc (commit Platform + băm hồ sơ do CLI điền, không gõ tay);
//   silk.lanes gộp cây việc, chỉ đọc. Khối AGENTS của repo này khớp mẫu ở commit ghim (không DRIFT). Không có checkout Platform ⇒ BỎ QUA có lý do, bỏ qua KHÔNG phải đạt.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { locatePlatform, profileDigestOf, runOperation } from '../src/toolchain.mjs';
import { loadInheritanceSource, OPERATIONS } from '../src/inheritance.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../..');
const PLATFORM = process.env.BIZCITY_PLATFORM_DIR ?? path.resolve(HERE, '../../../../bizcity-platform');
const work = mkdtempSync(path.join(tmpdir(), 'ob-l5-lanes-'));
const env = { ...process.env, OPENSILK_CACHE_DIR: path.join(work, 'cache') };
const loc = (() => { try { return locatePlatform({ appDir: work, env, platformDir: PLATFORM }); } catch (e) { return { state: 'UNAVAILABLE', tried: [e.message] }; } })();
const skip = loc.state === 'READY' ? false : `pinned bizcity-platform not available (${loc.tried?.join('; ') || PLATFORM}) — SKIP, not PASS`;
test.after(() => rmSync(work, { recursive: true, force: true }));
const app = path.join(work, 'app');
const git = (...a) => execFileSync('git', a, { cwd: app, encoding: 'utf8' }).trim();
const run = (opId, flags = {}) => runOperation({ appDir: app, opId, flags, env, platformDir: PLATFORM });

test('allowlist: lane flags on intake.start; intake.close writes and is stamped; silk.lanes only reads and is stamped', () => {
  for (const k of ['--parent', '--lane', '--owner', '--module']) assert.ok(OPERATIONS['intake.start'].options.includes(k), `intake.start ${k}`);
  const c = OPERATIONS['intake.close'];
  assert.ok(c, 'intake.close exists');
  assert.equal(c.writes, true);
  assert.equal(c.stamp, true, 'platform commit + profile digest filled by the CLI');
  for (const k of ['--failure', '--test']) assert.ok(c.multiOptions.includes(k), `${k} repeats`);
  for (const k of ['--platform-commit', '--profile']) assert.ok(!c.options.includes(k), `${k} is filled by the CLI`);
  const l = OPERATIONS['silk.lanes'];
  assert.ok(l, 'silk.lanes exists');
  assert.equal(l.writes, false);
  assert.equal(l.stamp, true, 'lanes checks receipts against the pinned commit');
  assert.ok(l.args.includes('--json'), 'status read from JSON');
  assert.ok(l.switches.includes('--require-close'));
});

test('pin: the profile pins a Platform commit that has lanes; this repo\'s AGENTS block matches the template at the pin', { skip }, () => {
  const pin = loadInheritanceSource().platform_tooling.commit;
  assert.ok(existsSync(path.join(loc.dir, 'tools', 'lib', 'silk-lanes.mjs')), `tools/lib/silk-lanes.mjs at ${pin.slice(0, 8)}`);
  const r = runOperation({ appDir: ROOT, opId: 'agents-block.preview', flags: {}, env, platformDir: PLATFORM });
  assert.equal(r.exit, 0, `AGENTS block drifts from the pinned template: ${r.output}${r.stderr}`);
});

test('parent + child through bizcity tool run: open child ⇒ MISSING; both closed ⇒ PASS with the pinned commit in the receipt', { skip }, () => {
  mkdirSync(app, { recursive: true });
  git('init', '-q', '-b', 'main'); git('config', 'user.email', 't@example.invalid'); git('config', 'user.name', 't'); git('config', 'core.autocrlf', 'false');
  writeFileSync(path.join(app, 'package.json'), '{"name":"demo","private":true}\n');
  git('add', '-A'); git('commit', '-qm', 'base'); git('branch', 'base');
  const start = (task, extra = {}) => { const s = run('intake.start', { task, ref: `#${task}`, target: 'main', query: 'làm tròn giá bán', decision: 'NO-OP', ...extra }); assert.equal(s.status, 'OK', s.output + s.stderr); git('add', '-A'); git('commit', '-qm', `intake: ${task}`); };
  start('P', { lane: 'OB-L5' });
  start('P.a', { parent: 'P', lane: 'A' });
  const open = run('silk.lanes', { base: 'base' });
  assert.equal(open.status, 'MISSING', open.output + open.stderr);
  for (const t of ['P.a', 'P']) { const c = run('intake.close', { task: t, outcome: 'DONE', test: 'node --test=0' }); assert.equal(c.status, 'OK', c.output + c.stderr); }
  git('add', '-A'); git('commit', '-qm', 'close');
  const done = run('silk.lanes', { base: 'base' });
  assert.equal(done.status, 'PASS', done.output + done.stderr);
  const profile = loadInheritanceSource();
  const rec = JSON.parse(readFileSync(path.join(app, 'docs', 'silk', 'intake', 'P.close.json'), 'utf8'));
  assert.equal(rec.environment.platform_commit, profile.platform_tooling.commit);
  assert.equal(rec.environment.profile_digest, profileDigestOf(profile));
  assert.deepEqual(rec.children, ['P.a']);
});

// [2027-01-02 08:11 PM Johnny Chu - Chu Hoàng Anh] OB-L5 L-409 — mã lỗi ghi tên mới open-backend của chính repo được đọc như khoá chuẩn open-silk (bizcity-platform #338); ghim cũ ra UNKNOWN
test('L-409: a close receipt citing hoanganh8389/open-backend:L-… of this repo resolves through the pinned tool (PASS, not UNKNOWN)', { skip }, () => {
  const app2 = path.join(work, 'app-alias');
  const g = (...a) => execFileSync('git', a, { cwd: app2, encoding: 'utf8' }).trim();
  const r = (opId, flags = {}) => runOperation({ appDir: app2, opId, flags, env, platformDir: PLATFORM });
  mkdirSync(path.join(app2, 'docs'), { recursive: true });
  g('init', '-q', '-b', 'main'); g('config', 'user.email', 't@example.invalid'); g('config', 'user.name', 't'); g('config', 'core.autocrlf', 'false');
  g('remote', 'add', 'origin', 'https://github.com/hoanganh8389/open-backend.git');
  writeFileSync(path.join(app2, 'package.json'), '{"name":"demo","private":true}\n');
  writeFileSync(path.join(app2, 'docs', 'LOI-DA-GAP.md'), '# Sổ\n\n| Mã | Loại | Triệu chứng | Nguyên nhân | Đã làm | Cách phòng | Trạng thái |\n|---|---|---|---|---|---|---|\n| L-7 | QT · P0 | x | y | z | w | mở |\n');
  g('add', '-A'); g('commit', '-qm', 'base'); g('branch', 'base');
  const s = r('intake.start', { task: 'Q', ref: '#Q', target: 'main', query: 'làm tròn giá bán', decision: 'NO-OP', lane: 'OB-L5' });
  assert.equal(s.status, 'OK', s.output + s.stderr); g('add', '-A'); g('commit', '-qm', 'intake: Q');
  const c = r('intake.close', { task: 'Q', outcome: 'DONE', test: 'node --test=0', failure: 'hoanganh8389/open-backend:L-7=linked' });
  assert.equal(c.status, 'OK', c.output + c.stderr); g('add', '-A'); g('commit', '-qm', 'close');
  const lanes = r('silk.lanes', { base: 'base', 'require-close': true });
  assert.equal(lanes.status, 'PASS', lanes.output + lanes.stderr);
  assert.doesNotMatch(lanes.output, /FAILURE_UNRESOLVED/);
});
