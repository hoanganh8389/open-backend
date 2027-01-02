// [2027-01-01 07:31 PM Johnny Chu - Chu Hoàng Anh] OB-L5 ONE-SILK-GATE — bước 4b (PHASE-009 · 64, L-400, SG01 / SG02 / SG18):
//   app mới dựng từ khuôn đã có khối AGENTS đúng bản ghim (agent con nhận cơ chế việc cha / con không cần prompt tay), mẫu PR, docs/silk/;
//   doctor báo lệch khối AGENTS và thiếu công cụ ghim ở mức CẢNH BÁO (không chặn app đang chạy: SG02), không bao giờ ĐẠT khi chưa đo.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadInheritanceSource } from '../src/inheritance.mjs';
import { managedBlock } from '../src/upgrade.mjs';
import { CHECKS } from '../src/doctor.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '../../..');
const TPL = path.join(REPO, 'templates', 'tarball-app');
const PLATFORM = process.env.BIZCITY_PLATFORM_DIR ?? path.resolve(REPO, '../bizcity-platform');
const profile = loadInheritanceSource();
const pinnedTemplate = (() => { try { return execFileSync('git', ['-C', PLATFORM, 'show', `${profile.platform_tooling.commit}:${profile.managed_templates.agents_block.path}`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }); } catch { return null; } })();
const skip = pinnedTemplate ? false : `pinned bizcity-platform not available at ${PLATFORM} — SKIP, not PASS`;
const check = (id) => CHECKS.find((c) => c.id === id);

test('pin: the pinned managed AGENTS block teaches sub-agent lanes (bizcity-platform #336)', { skip }, () => {
  assert.match(pinnedTemplate, /Chỉ khi việc được chia cho agent con/);
  assert.match(pinnedTemplate, /intake\.close/);
});

test('starter: AGENTS.md carries the managed block of the pin (no drift on day one), PR template and docs/silk/ ship with it', () => {
  const agents = path.join(TPL, 'AGENTS.md');
  assert.ok(existsSync(agents), 'templates/tarball-app/AGENTS.md');
  const blk = managedBlock(readFileSync(agents, 'utf8'));
  assert.ok(blk.present, 'complete managed block');
  assert.equal(blk.sha256, profile.managed_templates.agents_block.sha256, 'starter block = pinned template block (re-pin ⇒ refresh the starter in the same PR)');
  assert.ok(existsSync(path.join(TPL, '.github', 'pull_request_template.md')), 'PR template with the Silk line');
  assert.match(readFileSync(path.join(TPL, '.github', 'pull_request_template.md'), 'utf8'), /\*\*Silk:\*\*/);
  assert.ok(existsSync(path.join(TPL, 'docs', 'silk', 'README.md')), 'docs/silk/ exists so intake receipts have a home');
  // [2027-01-01 07:45 PM Johnny Chu - Chu Hoàng Anh] OB-L5 — app thử của doctor.test mang đúng khối của khuôn (doctor sạch ⇒ lời mời Star vẫn hiện)
  assert.equal(readFileSync(path.join(HERE, 'fixtures', 'app', 'AGENTS.md'), 'utf8'), readFileSync(path.join(TPL, 'AGENTS.md'), 'utf8'), 'test fixture app AGENTS.md = starter AGENTS.md');
});

test('doctor agents-block: missing ⇒ warn with the write command; pinned block ⇒ pass; other block ⇒ warn (never fail: existing apps keep upgrading)', async () => {
  const c = check('agents-block');
  assert.ok(c, 'doctor has an agents-block check');
  const dir = mkdtempSync(path.join(tmpdir(), 'ob-l5-doc-'));
  try {
    const none = await c.run({ app: dir });
    assert.equal(none.status, 'warn'); assert.match(none.remedy, /agents-block\.write/);
    writeFileSync(path.join(dir, 'AGENTS.md'), readFileSync(path.join(TPL, 'AGENTS.md'), 'utf8'));
    assert.equal((await c.run({ app: dir })).status, 'pass');
    writeFileSync(path.join(dir, 'AGENTS.md'), readFileSync(path.join(TPL, 'AGENTS.md'), 'utf8').replace('Silk Thread', 'Silk Thread (sửa tay)'));
    const drift = await c.run({ app: dir });
    assert.equal(drift.status, 'warn'); assert.match(drift.message, /differs|drift/i);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('doctor tooling: app without Silk ⇒ skip (not needed, not pass); app with Silk and the pinned Platform tool not found ⇒ warn naming the fetch command, never pass', async () => {
  const c = check('tooling');
  assert.ok(c, 'doctor has a tooling check');
  const dir = mkdtempSync(path.join(tmpdir(), 'ob-l5-tool-'));
  try {
    const ctx = { app: dir, env: { OPENSILK_CACHE_DIR: path.join(dir, 'cache') }, platformDir: path.join(dir, 'khong-co') };
    assert.equal((await c.run(ctx)).status, 'skip');
    mkdirSync(path.join(dir, 'docs', 'silk', 'intake'), { recursive: true }); writeFileSync(path.join(dir, 'docs', 'silk', 'intake', 'T-1.json'), '{}\n');
    const r = await c.run(ctx);
    assert.equal(r.status, 'warn'); assert.match(r.message, new RegExp(profile.platform_tooling.commit.slice(0, 8))); assert.match(r.remedy, /BIZCITY_PLATFORM_DIR|bizcity-platform/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
