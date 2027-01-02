#!/usr/bin/env node
// [2026-12-28 10:03 PM Johnny Chu - Chu Hoàng Anh] OB-L2-OB09R2 — đo đường quick start của người mới, từ gói phát hành, không checkout lõi:
//   đóng gói như tools/dong-goi.mjs (chỉ GỌI công cụ đó, gốc file:), đọc ĐÚNG khối lệnh `bizcity:quickstart` trong templates/tarball-app/README.md, chạy từng
//   lệnh trong thư mục tạm ngoài kho trên một CSDL rỗng mới, ghi giờ từng bước (init · install · migrate · install-modules · bootstrap · start→ready · first CRUD),
//   npm cache lạnh (thư mục cache mới mỗi lượt) và ấm (cache đã mồi một lượt không tính), N lượt, trung vị + lớn nhất; kèm máy / node / npm / Postgres.
//   Đối chiếu README với lời in của init: lệnh init in ra mà README không có ⇒ lượt đó HỎNG (ghi lại, không bỏ qua). Lượt hỏng ghi bước + lỗi, không bịa số.
//   Không in khoá. Thay thế duy nhất so với README (ghi vào bằng chứng): URL bản phát hành ⇒ tarball vừa đóng (cùng tệp dong-goi tạo; bản chưa đăng).
//
//   node packages/cli/scripts/measure-quickstart.mjs --admin-url <postgres url có quyền CREATE DATABASE> [--runs 3] [--modes cold,warm]
//        [--rel <thư mục gói đã đóng> | --release <vX.Y.Z>] [--out docs/receipts/OB09-R2-quickstart]
// [2026-12-30 07:27 PM Johnny Chu - Chu Hoàng Anh] OB-L2-OB09R2-0918 — --release vX.Y.Z (OB-L0 2026-12-30): đo trên bản ĐÃ PHÁT HÀNH, không thay gì: mọi dòng README chạy nguyên văn (CLI + lõi tải từ
//   GitHub Release); trước các lượt, tệp của release được tải về và kiểm sha256 = digest của release + SHA256SUMS (không tính giờ), ghi ở rep.artifact.
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
// [2027-01-01 05:57 PM Johnny Chu - Chu Hoàng Anh] OB-L1 L-394 — one reader of the README release pins (tools/ghim-quickstart.mjs)
import { releasePins } from '../../../tools/ghim-quickstart.mjs';

const run = promisify(execFile);
const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.join(HERE, '..', '..', '..');
const README = path.join(REPO, 'templates', 'tarball-app', 'README.md');
const VER = JSON.parse(readFileSync(path.join(REPO, 'packages', 'cli', 'package.json'), 'utf8')).version;
const WIN = process.platform === 'win32';
export const PRE_FIX_ROLE_WARN = 'accepted: v0.9.18 has no runtime login (the login role needs CREATEROLE), so readiness `role` is warn and the start is READY DEGRADED by design; only that case was accepted (role warn, every other check pass). Main and the next release start READY READY (runtime login in .env.run, plus DB_SET_ROLE since OB-L2 QS-EXPORTED-OWNER, which ships in the next release); the README steps measured here (DATABASE_URL inline on init, `unset DATABASE_URL` before start) are proven on v0.9.18.';
export const STEPS = ['init', 'install', 'migrate', 'install-modules', 'bootstrap', 'start-ready', 'first-crud'];
export const CURLS = ['GET /api/v1/system/health/ready', 'POST /api/v1/auth/login', 'POST /api/v1/auth/change-password', 'POST /api/v1/auth/login', 'POST /api/v1/hello/notes', 'GET /api/v1/hello/notes'];

/** Lệnh của khối `bizcity:quickstart` (bỏ chú thích, dòng trống). */
export function quickstartCommands(text) {
  const m = text.match(/<!-- bizcity:quickstart:start -->\s*```bash\n([\s\S]*?)```\s*<!-- bizcity:quickstart:end -->/);
  if (!m) throw new Error(`no bizcity:quickstart block in ${README}`);
  return m[1].split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
}

/** Phân loại một dòng của khối: bước đo + cách chạy. Dòng lạ ⇒ lỗi (README có bước mà phép đo không chạy). */
export function classify(line) {
  if (/^export [A-Z_]+=/.test(line)) return { kind: 'export', name: line.slice(7, line.indexOf('=')), value: line.slice(line.indexOf('=') + 1) };
  if (/^unset [A-Z_]+$/.test(line)) return { kind: 'unset', name: line.slice(6) };
  const pre = line.match(/^((?:[A-Z_]+=\S+ )+)(npx .* bizcity init \S+)$/); // VAR=value npx … init: the variable for that command only, nothing exported
  if (pre) return { kind: 'run', step: 'init', argv: pre[2].split(' '), env: Object.fromEntries(pre[1].trim().split(' ').map((a) => [a.slice(0, a.indexOf('=')), a.slice(a.indexOf('=') + 1)])) };
  if (/^npx .* bizcity init \S+$/.test(line)) return { kind: 'run', step: 'init', argv: line.split(' ') };
  if (/^cd \S+$/.test(line)) return { kind: 'cd', dir: line.slice(3) };
  if (line === 'npm install') return { kind: 'run', step: 'install', argv: ['npm', 'install'] };
  const ops = line.match(/^node --env-file=\.env ops\.mjs (migrate|install|bootstrap)$/);
  if (ops) return { kind: 'run', step: ops[1] === 'install' ? 'install-modules' : ops[1], argv: line.split(' ') };
  if (/^node (--env-file=\S+ )+main\.mjs$/.test(line)) return { kind: 'start', step: 'start-ready', argv: line.split(' ') };
  const c = line.match(/^curl (?:-X (POST) )?(http:\/\/127\.0\.0\.1:(\d+))(\/\S+)/);
  if (c) return { kind: 'curl', step: line.includes('/system/health/') ? 'start-ready' : 'first-crud', method: c[1] ?? 'GET', path: c[4], port: Number(c[3]), call: `${c[1] ?? 'GET'} ${c[4]}` };
  throw new Error(`README quick start line the measurement does not know: ${line}`);
}

// [2026-12-31 02:11 AM Johnny Chu - Chu Hoàng Anh] OB-L2 QS-EXPORTED-OWNER — the verdict on health/ready: null = the start counts, otherwise why it does not.
/** Strict start verdict for health/ready data { state, checks }: READY passes; DEGRADED passes only with acceptPreFixRoleWarn (releases up to v0.9.18) and only when
 *  `role` is warn and every other check passes. Returns null or the reason. */
export function startVerdict(data, { acceptPreFixRoleWarn = false } = {}) {
  const state = data?.state, checks = data?.checks ?? {};
  if (state === 'READY') return null;
  const notPass = Object.entries(checks).filter(([, v]) => !/^(pass|skip)/.test(String(v)));
  if (state === 'DEGRADED' && acceptPreFixRoleWarn && notPass.length === 1 && notPass[0][0] === 'role' && /^warn/.test(String(notPass[0][1]))) return null;
  return `health/ready state ${state}, want READY${notPass.length ? ` (${notPass.map(([k, v]) => `${k}: ${String(v).slice(0, 80)}`).join('; ')})` : ''}${state === 'DEGRADED' && acceptPreFixRoleWarn ? ' — the pre-fix allowance covers role warn alone' : ''}`;
}

const median = (xs) => { const s = [...xs].sort((a, b) => a - b); const n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : null; };
const r1 = (ms) => (ms == null ? null : Math.round(ms / 100) / 10);
const scrub = (s, secrets) => { let t = String(s ?? ''); for (const x of secrets) if (x) t = t.split(x).join('<redacted>'); return t.replace(/postgres(ql)?:\/\/[^\s"']+/g, 'postgres://<redacted>').split(os.homedir()).join('~').slice(-1500); };
export const portFree = (p) => new Promise((ok) => { const s = createServer(); s.once('error', () => ok(false)); s.listen(p, '127.0.0.1', () => s.close(() => ok(true))); });

// [2026-12-30 09:12 PM Johnny Chu - Chu Hoàng Anh] OB-L2-OB09R2-0918 (OB-L0 2026-12-30: measure under the not-quiet rule when other load cannot be stopped)
//   --conditions <file.json> { quiet: boolean, reason?: string, before: string[], watch: string[] }: what was running before the runs (written by the
//   operator), plus `docker stats` of the `watch` containers sampled every 30 s during the runs (async: never blocks the timed steps) and once after.
//   The record and its markdown say "quiet" or "not quiet"; a not-quiet record is published as it is, never presented as quiet.
const execAsync = promisify(execFile);
async function dockerStats(names) {
  if (!names.length) return [];
  try {
    const r = await execAsync('docker', ['stats', '--no-stream', '--format', '{{.Name}}\t{{.CPUPerc}}\t{{.MemUsage}}', ...names], { encoding: 'utf8', timeout: 20_000 });
    return r.stdout.trim().split('\n').filter(Boolean).map((l) => { const [name, cpu, mem] = l.split('\t'); return { name, cpuPct: Number.parseFloat(cpu), mem }; });
  } catch (e) { return [{ error: String(e.message ?? e).slice(0, 200) }]; }
}
export function watchConditions(file) {
  const c = JSON.parse(readFileSync(file, 'utf8'));
  if (typeof c.quiet !== 'boolean' || !Array.isArray(c.before) || !Array.isArray(c.watch ?? [])) throw new Error(`--conditions ${file}: need { quiet: boolean, before: string[], watch: string[] }`);
  const watch = c.watch ?? [];
  const samples = [];
  let busy = false;
  const t = setInterval(async () => { if (busy) return; busy = true; try { samples.push({ at: new Date().toISOString(), stats: await dockerStats(watch) }); } finally { busy = false; } }, 30_000);
  t.unref?.();
  return async () => {
    clearInterval(t);
    const after = { at: new Date().toISOString(), stats: await dockerStats(watch) };
    const summary = Object.fromEntries(watch.map((n) => { const xs = samples.flatMap((x) => x.stats).filter((x) => x.name === n && Number.isFinite(x.cpuPct)).map((x) => x.cpuPct).sort((a, b) => a - b); return [n, xs.length ? { samples: xs.length, medianCpuPct: xs[xs.length >> 1], maxCpuPct: xs.at(-1) } : { samples: 0 }]; }));
    return { quiet: c.quiet, ...(c.reason ? { reason: c.reason } : {}), before: c.before, watch, samples, after, summary };
  };
}
export function conditionsMarkdown(cd) {
  if (!cd) return [];
  const L = [`Conditions: **${cd.quiet ? 'quiet' : 'not quiet'}**${cd.reason ? ` — ${cd.reason}` : ''}.`, ''];
  if (cd.before.length) L.push('Before the runs:', '', ...cd.before.map((x) => `- ${x}`), '');
  for (const [n, x] of Object.entries(cd.summary ?? {})) L.push(`- \`${n}\` during the runs: ${x.samples ? `${x.samples} samples, CPU median ${x.medianCpuPct}% · max ${x.maxCpuPct}%` : 'no sample'}`);
  const af = (cd.after?.stats ?? []).filter((x) => x.name).map((x) => `\`${x.name}\` ${x.cpuPct}%`);
  if (af.length) L.push(`- after the runs (${cd.after.at}): ${af.join(', ')}`);
  L.push('');
  return L;
}

/** --accept-pre-fix-role-warn: only with --release at or before v0.9.18 (the last release without a runtime login). */
export function preFixGuard(o) {
  if (!o.acceptPreFixRoleWarn) return;
  const v = /^v(\d+)\.(\d+)\.(\d+)$/.exec(o.release ?? '');
  if (!v || [Number(v[1]), Number(v[2]), Number(v[3])].reduce((a, n) => a * 1000 + n, 0) > 9018) throw new Error('--accept-pre-fix-role-warn covers only a published release up to v0.9.18 (no runtime login before #1269); packed trees and later releases must start READY READY');
}

// [2027-01-01 05:57 PM Johnny Chu - Chu Hoàng Anh] OB-L1 L-394 — --release vX runs the README "as written": a README that pins another release would
//   measure that release under the name vX (v0.9.19: the block still installed the v0.9.18 CLI, the start came up DEGRADED). Refuse before any run.
/** Throws when `release` (vX.Y.Z) is given and the quick-start block of `readmeText` pins another release. No --release: nothing to check (the URL is replaced). */
export function releasePinGuard(release, readmeText) {
  if (!release) return;
  const want = release.slice(1);
  const off = releasePins(quickstartCommands(readmeText).join('\n')).filter((p) => p.tag !== want || p.version !== want);
  if (off.length) throw new Error(`README quick start pins ${off.map((p) => `v${p.tag}/bizcity-${p.pkg}-${p.version}.tgz`).join(', ')}, not the release named by --release ${release}: running it "as written" would measure that other release. Update the quick-start URLs (tools/ghim-quickstart.mjs lists the files) or measure the release the README names.`);
}

function args(argv) {
  const o = { runs: 3, modes: ['cold', 'warm'], out: path.join(REPO, 'docs', 'receipts', 'OB09-R2-quickstart'), adminUrl: process.env.OB09_ADMIN_URL ?? process.env.TEST_DATABASE_URL, rel: null, release: null, conditions: null };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i], v = argv[i + 1];
    if (a === '--conditions') { o.conditions = path.resolve(v); i++; } else if (a === '--runs') { o.runs = Number(v); i++; } else if (a === '--modes') { o.modes = v.split(','); i++; } else if (a === '--out') { o.out = path.resolve(v); i++; } else if (a === '--admin-url') { o.adminUrl = v; i++; } else if (a === '--rel') { o.rel = path.resolve(v); i++; } else if (a === '--release') { o.release = v; i++; } else if (a === '--accept-pre-fix-role-warn') { o.acceptPreFixRoleWarn = true; } else throw new Error(`unknown flag ${a}`);
  }
  if (!o.adminUrl) throw new Error('need --admin-url (or OB09_ADMIN_URL / TEST_DATABASE_URL): a Postgres URL allowed to CREATE DATABASE');
  if (!(o.runs >= 1)) throw new Error('--runs must be ≥ 1');
  if (o.rel && o.release) throw new Error('--rel and --release cannot be used together');
  if (o.release && !/^v\d+\.\d+\.\d+$/.test(o.release)) throw new Error(`--release ${o.release}: a published tag vX.Y.Z`);
  preFixGuard(o);
  return o;
}

export async function freshDb(adminUrl, name) {
  const c = new pg.Client({ connectionString: adminUrl }); await c.connect();
  try { await c.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`); await c.query(`CREATE DATABASE ${name}`); } finally { await c.end(); }
  const u = new URL(adminUrl); u.pathname = `/${name}`; return u.toString();
}

// [2026-12-30 07:28 PM Johnny Chu - Chu Hoàng Anh] OB-L2-OB09R2-0918 — tải tệp của một GitHub Release đã phát hành, kiểm từng tệp: sha256 = digest của release = dòng SHA256SUMS
export async function fetchRelease(tag, dir, repo = 'hoanganh8389/open-backend') {
  const { createHash } = await import('node:crypto');
  const r = await fetch(`https://api.github.com/repos/${repo}/releases/tags/${tag}`, { headers: { 'user-agent': 'open-backend-measure', accept: 'application/vnd.github+json' } });
  const rel = await r.json();
  if (r.status !== 200 || rel.draft || !rel.published_at) throw new Error(`${repo}@${tag}: not a published release (HTTP ${r.status})`);
  mkdirSync(dir, { recursive: true });
  const files = {};
  for (const a of rel.assets) { const d = await fetch(a.browser_download_url); files[a.name] = { buf: Buffer.from(await d.arrayBuffer()), digest: String(a.digest ?? '').replace(/^sha256:/, '') }; writeFileSync(path.join(dir, a.name), files[a.name].buf); }
  const sums = Object.fromEntries((files.SHA256SUMS?.buf.toString('utf8') ?? '').trim().split('\n').map((l) => { const [h, f] = l.trim().split(/\s+\*?/); return [f, h]; }));
  const assets = Object.entries(files).filter(([n]) => n !== 'SHA256SUMS').map(([name, x]) => ({ name, sha256: createHash('sha256').update(x.buf).digest('hex'), releaseDigest: x.digest, sums: sums[name] ?? null }));
  const listed = assets.filter((a) => a.sums !== null);
  const bad = listed.filter((a) => a.sha256 !== a.releaseDigest || a.sha256 !== a.sums);
  if (!listed.some((a) => a.name.startsWith('bizcity-cli-')) || bad.length) throw new Error(`${tag}: assets do not match the release digest / SHA256SUMS: ${bad.map((a) => a.name).join(', ') || 'CLI tarball not listed'}`);
  return { source: 'github-release', repo, tag, publishedAt: rel.published_at, assets: listed };
}

/** Một lượt: chạy khối README từ đầu tới cuối. Trả { ok, steps: {step: ms}, failed?, error? } — không ném. */
// [2026-12-29 03:06 PM Johnny Chu - Chu Hoàng Anh] OB-L2-LEAN10 — xuất cho measure-footprint.mjs; probe({ pid, appDir, dbUrl }) chạy SAU bước cuối, khi app còn chạy (không tính giờ) ⇒ r.footprint
// [2026-12-31 02:07 AM Johnny Chu - Chu Hoàng Anh] OB-L2 QS-EXPORTED-OWNER (OB-L3 J01 --local, regression from #1269) — shellEnv: variables already exported in the
//   reader's shell before the block (DATABASE_URL of the owner: the value `--env-file` never overrides). The start step is STRICT: `READY READY` and health/ready
//   state READY, or the run fails. The runner accepted any `READY <state>` line, which is how an owner login with no DB_SET_ROLE went unseen.
//   acceptPreFixRoleWarn: only for a published release up to v0.9.18 (no runtime login yet: the login role needs CREATEROLE, so readiness `role` is warn and
//   the state DEGRADED by design). Accepts DEGRADED only when `role` is warn and every other check passes; role FAIL, or any other degraded check, still fails.
export async function oneRun({ commands, rel, dbUrl, cache, work, probe = null, shellEnv = {}, acceptPreFixRoleWarn = false }) {
  const env = { ...process.env, npm_config_cache: cache, npm_config_update_notifier: 'false', OTEL_SDK_DISABLED: 'true' };
  for (const k of ['DATABASE_URL', 'JWT_SECRET', 'BIZCITY_SECRETS_KEY', 'DB_SET_ROLE', 'APP_RUNTIME_ROLE', 'PORT', 'NODE_ENV', 'TENANT_CODE', 'TEST_DATABASE_URL', 'OB09_ADMIN_URL', 'npm_config_prefix', 'INIT_CWD']) delete env[k];
  for (const [k, v] of Object.entries(shellEnv)) env[k] = v;
  const steps = Object.fromEntries(STEPS.map((s) => [s, 0]));
  let cwd = work, server = null, secrets = [], step = 'setup', initNext = [];
  const tokens = {}; let signin = null; const newPassword = `Qs-${Math.random().toString(36).slice(2)}-Ob9!`;
  const timed = async (s, fn) => { step = s; const t = performance.now(); try { return await fn(); } finally { steps[s] += performance.now() - t; } };
  try {
    for (const line of commands) {
      const c = classify(line);
      if (c.kind === 'export') { env[c.name] = c.name === 'DATABASE_URL' ? dbUrl : c.value; continue; }
      if (c.kind === 'unset') { delete env[c.name]; continue; }
      if (c.kind === 'cd') { cwd = path.join(cwd, c.dir); continue; }
      if (c.kind === 'run') {
        // [2026-12-30 07:27 PM Johnny Chu - Chu Hoàng Anh] OB-L2-OB09R2-0918 — rel = null (--release): no substitution, the line runs as written against the published release
        let argv = !rel ? c.argv : c.argv.map((a) => a.replace(/^https:\/\/github\.com\/hoanganh8389\/open-backend\/releases\/download\/v[^/]+\/(bizcity-[a-z-]+-)[^/]+?\.tgz$/, (_m, f) => path.join(rel, `${f}${VER}.tgz`)));
        if (c.step === 'init' && rel) argv = [...argv, '--core-from', rel]; // the only substitution: core from the packed folder (not yet a published release)
        const [exe, ...rest] = argv;
        const cmdEnv = c.env ? { ...env, ...Object.fromEntries(Object.keys(c.env).map((k) => [k, k === 'DATABASE_URL' ? dbUrl : c.env[k]])) } : env; // VAR=value cmd: for that command only
        const res = await timed(c.step, () => run(exe === 'node' ? process.execPath : WIN ? `${exe}.cmd` : exe, rest, { cwd, env: cmdEnv, encoding: 'utf8', shell: WIN && exe !== 'node', maxBuffer: 1 << 26, timeout: 900_000 }).catch((e) => { e.failed = true; return e; }));
        if (res.failed) throw Object.assign(new Error(`${line} exited ${res.code}`), { out: `${res.stdout ?? ''}${res.stderr ?? ''}` });
        if (c.step === 'init') {
          const app = path.join(cwd, argv[argv.indexOf('init') + 1]);
          const dotenv = readFileSync(path.join(app, '.env'), 'utf8');
          secrets = ['JWT_SECRET', 'BIZCITY_SECRETS_KEY'].map((k) => dotenv.match(new RegExp(`^${k}=(.*)$`, 'm'))?.[1]).filter(Boolean);
          const out = `${res.stdout}${res.stderr}`;
          if (secrets.some((s) => out.includes(s))) throw new Error('init printed a secret');
          initNext = out.split('\n').slice(out.split('\n').findIndex((l) => l.trim() === 'next:') + 1).map((l) => l.trim()).filter((l) => l && !l.startsWith('#') && !l.startsWith('cd '));
          const missing = initNext.filter((l) => !commands.includes(l));
          if (missing.length) throw new Error(`init prints commands the README quick start does not have: ${missing.join(' | ')}`);
        }
        if (c.step === 'bootstrap') signin = Object.fromEntries(readFileSync(path.join(cwd, '.owner-signin.txt'), 'utf8').split(/\r?\n/).filter((l) => l.includes('=') && !l.startsWith('#')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
        continue;
      }
      if (c.kind === 'start') {
        await timed('start-ready', () => new Promise((ok, no) => {
          server = spawn(process.execPath, c.argv.slice(1), { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
          let log = '';
          const t = setTimeout(() => no(Object.assign(new Error('no READY line in 120 s'), { out: log })), 120_000);
          const on = (d) => { log += d; const m = /READY (\S+)/.exec(log); if (m) { clearTimeout(t); server.removeAllListeners('exit'); if (m[1] !== 'READY' && !(acceptPreFixRoleWarn && m[1] === 'DEGRADED')) no(Object.assign(new Error(`server READY ${m[1]}, want READY READY`), { out: log })); else ok(); } };
          server.stdout.on('data', on); server.stderr.on('data', on);
          server.on('exit', (code) => { clearTimeout(t); no(Object.assign(new Error(`server exited ${code}`), { out: log })); });
        }));
        continue;
      }
      // curl: the same request with fetch; placeholders filled from .owner-signin.txt and the previous answers
      const base = `http://127.0.0.1:${c.port}`;
      const bodyFor = { 'POST /api/v1/auth/login': () => ({ tenantCode: signin.tenant, email: signin.email, password: tokens.changed ? newPassword : signin.password }), 'POST /api/v1/auth/change-password': () => ({ currentPassword: signin.password, newPassword }), 'POST /api/v1/hello/notes': () => ({ title: 'first note' }) }[c.call];
      await timed(c.step, async () => {
        const headers = { ...(bodyFor ? { 'content-type': 'application/json' } : {}), ...(tokens.access && !c.path.startsWith('/api/v1/auth/login') && c.path !== '/api/v1/system/health/ready' ? { authorization: `Bearer ${tokens.access}` } : {}), ...(c.call === 'POST /api/v1/hello/notes' ? { 'idempotency-key': `first-note-${Date.now()}` } : {}) };
        const res = await fetch(`${base}${c.path}`, { method: c.method, headers, body: bodyFor ? JSON.stringify(bodyFor()) : undefined });
        const text = await res.text();
        if (!res.ok) throw Object.assign(new Error(`${c.call} → HTTP ${res.status}`), { out: text });
        if (c.path === '/api/v1/system/health/ready') { const d = JSON.parse(text); const bad = startVerdict(d.data ?? d, { acceptPreFixRoleWarn }); if (bad) throw Object.assign(new Error(bad), { out: text }); }
        const j = text ? JSON.parse(text) : {};
        if (c.path === '/api/v1/auth/login') tokens.access = j.data?.accessToken ?? j.accessToken;
        if (c.path === '/api/v1/auth/change-password') { tokens.changed = true; tokens.access = j.data?.accessToken ?? j.accessToken ?? tokens.access; }
        if (c.call === 'GET /api/v1/hello/notes' && !text.includes('first note')) throw new Error('the note just created is not in the list');
      });
    }
    step = 'footprint'; const footprint = probe && server ? await probe({ pid: server.pid, appDir: cwd, dbUrl }) : undefined;
    return { ok: true, steps: Object.fromEntries(Object.entries(steps).map(([k, v]) => [k, r1(v)])), total: r1(Object.values(steps).reduce((a, b) => a + b, 0)), ...(footprint ? { footprint } : {}) };
  } catch (e) {
    return { ok: false, failedStep: step, error: scrub(e.message, secrets), output: scrub(e.out, secrets), steps: Object.fromEntries(Object.entries(steps).map(([k, v]) => [k, r1(v)])) };
  } finally {
    if (server) { server.kill(); await new Promise((ok) => { server.once('exit', ok); setTimeout(ok, 5000); }); }
  }
}

export async function machine(adminUrl) {
  const c = new pg.Client({ connectionString: adminUrl }); await c.connect();
  let pgVersion, superuser; try { pgVersion = (await c.query('SHOW server_version')).rows[0].server_version; superuser = (await c.query('SELECT rolsuper FROM pg_roles WHERE rolname = current_user')).rows[0]?.rolsuper ?? null; } finally { await c.end(); }
  const npmV = (await run(WIN ? 'npm.cmd' : 'npm', ['--version'], { encoding: 'utf8', shell: WIN })).stdout.trim();
  const cpus = os.cpus();
  // [2026-12-29 03:16 AM Johnny Chu - Chu Hoàng Anh] OB-L3 — kiem-tien: Math.round ở đây là GB RAM của máy đo, không phải tiền
  return { os: `${os.type()} ${os.release()} ${os.arch()}`, cpu: cpus[0]?.model?.trim(), cores: cpus.length, memGb: Math.round(os.totalmem() / 2 ** 30), node: process.version, npm: npmV, postgres: pgVersion, superuserLogin: superuser }; // kiem-tien: bỏ qua — làm tròn tổng RAM (GB) để in hồ sơ máy đo, không phải tiền
}

export function summary(runs) {
  const ok = runs.filter((r) => r.ok);
  const by = (k) => ok.map((r) => (k === 'total' ? r.total : r.steps[k]));
  return { runs: runs.length, passed: ok.length, failed: runs.length - ok.length, median: Object.fromEntries([...STEPS, 'total'].map((k) => [k, ok.length ? r1(median(by(k)) * 1000) : null])), max: Object.fromEntries([...STEPS, 'total'].map((k) => [k, ok.length ? Math.max(...by(k)) : null])), milestones: milestoneStats(ok) };
}

// [2026-12-29 11:27 AM Johnny Chu - Chu Hoàng Anh] OB-L2-LEAN06 — LEAN-06: hai mốc người mới quan tâm, cộng từ các bước đã đo (không đo lại): backend đầu tiên = init … start→ready (máy chủ trả ready);
//   CRUD có xác thực đầu tiên = mốc đó + first-crud (đăng nhập, đổi mật khẩu tạm, đăng nhập lại, tạo + đọc một bản ghi bằng vé). Không có mục tiêu: mục tiêu chờ chủ duyệt (FR07).
export const FIRST_BACKEND_STEPS = STEPS.slice(0, STEPS.indexOf('start-ready') + 1);
const sum1 = (xs) => Math.round(xs.reduce((a, b) => a + b, 0) * 10) / 10;
/** Mốc của một lượt đạt (giây), cộng từ bước. */
export function milestones(run) {
  const firstBackendS = sum1(FIRST_BACKEND_STEPS.map((k) => run.steps[k]));
  return { firstBackendS, firstCrudS: sum1([firstBackendS, run.steps['first-crud']]) };
}
function milestoneStats(ok) {
  const m = ok.map(milestones);
  const st = (k) => (m.length ? { median: Math.round(median(m.map((x) => x[k])) * 10) / 10, max: Math.max(...m.map((x) => x[k])) } : { median: null, max: null });
  return { firstBackendS: st('firstBackendS'), firstCrudS: st('firstCrudS') };
}

// [2026-12-29 11:27 AM Johnny Chu - Chu Hoàng Anh] OB-L2-LEAN06 — LEAN-06: điều kiện đo, ghi vào bằng chứng ("preconditions stated"); máy / node / npm / Postgres đo được ghi riêng ở machine.
export const PRECONDITIONS = [
  'A PostgreSQL server is already running and reachable; the measurement connects with a role allowed to CREATE DATABASE and each run gets a new empty database. Starting PostgreSQL is not counted.',
  'Node.js and npm are already installed (versions in machine); installing them is not counted.',
  'The core comes from release tarballs packed from the current source before the runs (packSeconds, not counted); the app is built in a temporary folder outside the repository and never reads a core checkout.',
  'Network access to the npm registry: cold runs download every registry package into a new empty cache; warm runs share one cache filled by an uncounted priming run.',
  'Port 4100 on 127.0.0.1 is free; runs are sequential on one machine; other load on the machine or the PostgreSQL server is not controlled.',
  'Time to first backend = init + install + migrate + install-modules + bootstrap + start-ready; time to first authenticated CRUD = that + first-crud. Measured only: no target is set (owner decision pending, FR07).',
];

// [2026-12-30 07:27 PM Johnny Chu - Chu Hoàng Anh] OB-L2-OB09R2-0918 — the same list for a run against a published release; only the line about where the core comes from differs
export const PRECONDITIONS_RELEASE = PRECONDITIONS.map((p) => (p.startsWith('The core comes from') ? 'The CLI and the core come from the published GitHub Release named in `artifact` (downloaded by the README commands themselves; the assets were also downloaded once before the runs and checked against the release digest and SHA256SUMS, not counted); the app is built in a temporary folder outside the repository and never reads a core checkout.' : p));
/** The preconditions a record must state: packed tarballs, or a published release (`artifact`). */
export const preconditionsFor = (rep) => (rep?.artifact ? PRECONDITIONS_RELEASE : PRECONDITIONS);

/** Lỗi của một bản ghi đo (rỗng = đạt): đúng khuôn, đo đúng khối README hiện tại, mỗi chế độ có lượt đạt, lượt hỏng có bước + lỗi, số tổng hợp khớp các lượt, mốc và điều kiện được nêu. */
export function checkRecord(rep, commands) {
  const out = [];
  if (rep?.schema !== 'ob09-r2-quickstart@2') return [`schema ${rep?.schema}: need ob09-r2-quickstart@2`];
  if (JSON.stringify(rep.commands) !== JSON.stringify(commands)) out.push('the record measured another quick start block than the README has now: rerun the measurement');
  if (rep.source?.dirty !== false) out.push('measured from a dirty working tree');
  if (JSON.stringify(rep.preconditions) !== JSON.stringify(preconditionsFor(rep))) out.push('preconditions missing or not the stated list');
  if (rep.artifact && !(rep.artifact.source === 'github-release' && /^v\d+\.\d+\.\d+$/.test(rep.artifact.tag) && rep.artifact.tag === `v${rep.version}` && rep.artifact.assets?.length && rep.artifact.assets.every((a) => /^[0-9a-f]{64}$/.test(a.sha256) && a.sha256 === a.releaseDigest && a.sha256 === a.sums))) out.push('artifact: not a published release whose every asset matches its digest and SHA256SUMS');
  // [2026-12-30 08:41 PM Johnny Chu - Chu Hoàng Anh] OB-L2-OB09R2-0918 — G15 (#1260) reads the top-level release against journeys.json › target.tag: a release measurement carries it, a source-tree one does not
  if (rep.artifact ? rep.release !== rep.artifact.tag : rep.release !== undefined) out.push('release: a release measurement carries release = artifact.tag (G15); a source-tree one has none');
  for (const k of ['os', 'cpu', 'node', 'npm', 'postgres']) if (!rep.machine?.[k]) out.push(`machine.${k} missing`);
  if (!rep.modes || !Object.keys(rep.modes).length) out.push('no measured mode');
  for (const [mode, m] of Object.entries(rep.modes ?? {})) {
    const ok = m.runs.filter((r) => r.ok);
    if (!ok.length) out.push(`${mode}: no passing run`);
    for (const [i, r] of m.runs.entries()) {
      if (r.ok) { for (const k of STEPS) if (typeof r.steps?.[k] !== 'number') out.push(`${mode} run ${i + 1}: step ${k} not measured`); }
      else if (!r.failedStep || !r.error) out.push(`${mode} run ${i + 1}: failed run without step and error`);
    }
    const want = summary(m.runs);
    if (JSON.stringify(m.summary) !== JSON.stringify(want)) out.push(`${mode}: summary does not match its runs`);
  }
  return out;
}

function markdown(rep) {
  const L = [];
  L.push('# OB09-R2 — quick start from release artifacts, measured', '');
  L.push(`<!-- generated by packages/cli/scripts/measure-quickstart.mjs on ${rep.generatedAt}; do not edit by hand, rerun the script -->`, '');
  L.push(`The exact \`bizcity:quickstart\` block of [templates/tarball-app/README.md](../../templates/tarball-app/README.md), run line by line in a temporary folder outside the repository on a new empty PostgreSQL database each run. ${rep.artifact ? `Core and CLI from the published GitHub Release ${rep.artifact.tag} (${rep.artifact.assets.length} assets checked against the release digest and SHA256SUMS), measured from source \`${rep.source.commit.slice(0, 12)}\`.` : `Core and CLI packed with \`tools/dong-goi.mjs\` (version ${rep.version}, source \`${rep.source.commit.slice(0, 12)}\`${rep.source.dirty ? ', working tree had uncommitted changes' : ''}).`} Seconds, wall clock.`, '');
  L.push(`Substitution: ${rep.substitution}`, '');
  L.push(`Machine: ${rep.machine.os} · ${rep.machine.cpu} (${rep.machine.cores} threads) · ${rep.machine.memGb} GB · Node ${rep.machine.node} · npm ${rep.machine.npm} · PostgreSQL ${rep.machine.postgres}${rep.machine.superuserLogin ? ' (the login role is a superuser, so the server reports READY DEGRADED)' : ''}${rep.preFixRoleWarn ? `. Start state: ${rep.preFixRoleWarn}` : ''}. Packing: ${rep.packSeconds == null ? 'reused folder (not timed)' : `${rep.packSeconds} s (not part of the newcomer path)`}.`, '');
  L.push('Preconditions:', '', ...rep.preconditions.map((p) => `- ${p}`), '');
  L.push(...conditionsMarkdown(rep.conditions)); // [2026-12-30 09:12 PM Johnny Chu - Chu Hoàng Anh] OB-L2-OB09R2-0918 (OB-L0 2026-12-30: measure under the not-quiet rule when other load cannot be stopped) // [2026-12-29 11:27 AM Johnny Chu - Chu Hoàng Anh] OB-L2-LEAN06 — LEAN-06
  for (const [mode, m] of Object.entries(rep.modes)) {
    L.push(`## ${mode} npm cache — ${m.summary.passed}/${m.summary.runs} runs passed`, '', `${m.note}`, '');
    L.push(`| Step | ${m.runs.map((_, i) => `run ${i + 1}`).join(' | ')} | median | max |`, `|---|${m.runs.map(() => '---:').join('|')}|---:|---:|`);
    for (const k of [...STEPS, 'total']) L.push(`| ${k} | ${m.runs.map((r) => (r.ok ? (k === 'total' ? r.total : r.steps[k]) : k === r.failedStep ? 'FAILED' : '—')).join(' | ')} | ${m.summary.median[k] ?? '—'} | ${m.summary.max[k] ?? '—'} |`);
    const ms = m.summary.milestones; // [2026-12-29 11:27 AM Johnny Chu - Chu Hoàng Anh] OB-L2-LEAN06 — LEAN-06
    L.push('', `Time to first backend (ready): median ${ms.firstBackendS.median ?? '—'} s · max ${ms.firstBackendS.max ?? '—'} s. Time to first authenticated CRUD: median ${ms.firstCrudS.median ?? '—'} s · max ${ms.firstCrudS.max ?? '—'} s.`);
    for (const [i, r] of m.runs.entries()) if (!r.ok) L.push('', `Run ${i + 1} failed at \`${r.failedStep}\`: ${r.error}`);
    L.push('');
  }
  L.push('Steps: `init` = `npx --yes --package <cli tgz> bizcity init myapp` (fetches the CLI and its core dependencies, then init) · `install` = `npm install` in the app · `migrate` / `install-modules` / `bootstrap` = the three `node --env-file=.env ops.mjs …` lines · `start-ready` = start until `READY` plus `GET health/ready` · `first-crud` = login, change the temporary password, login again, create a `hello.note`, list it.', '');
  return `${L.join('\n')}\n`;
}

async function main() {
  const o = args(process.argv);
  const readmeText = readFileSync(README, 'utf8');
  releasePinGuard(o.release, readmeText); // [2027-01-01 05:57 PM Johnny Chu - Chu Hoàng Anh] OB-L1 L-394 — before any run
  const commands = quickstartCommands(readmeText);
  const calls = commands.map(classify).filter((c) => c.kind === 'curl').map((c) => c.call);
  if (JSON.stringify(calls) !== JSON.stringify(CURLS)) throw new Error(`README quick start calls ${calls.join(', ')}; the measurement implements ${CURLS.join(', ')}`);
  const port = commands.map(classify).find((c) => c.kind === 'curl').port;
  const home = mkdtempSync(path.join(os.tmpdir(), 'ob09r2-'));
  const relOk = path.relative(REPO, home); if (!(relOk.startsWith('..') || path.isAbsolute(relOk))) throw new Error('temp folder inside the repository');
  let rel = o.rel, packSeconds = null, artifact = null;
  if (o.release) artifact = await fetchRelease(o.release, path.join(home, 'release'));
  else if (!rel) {
    rel = path.join(home, 'rel');
    const t = performance.now();
    await run(process.execPath, ['tools/dong-goi.mjs', VER, rel, '--goc', `file:${rel.split(path.sep).join('/')}/`], { cwd: REPO, encoding: 'utf8', maxBuffer: 1 << 26, timeout: 900_000 });
    packSeconds = r1(performance.now() - t);
  }
  const git = async (...a) => (await run('git', a, { cwd: REPO, encoding: 'utf8' })).stdout.trim();
  const rep = { schema: 'ob09-r2-quickstart@2', preconditions: artifact ? PRECONDITIONS_RELEASE : PRECONDITIONS, generatedAt: new Date().toISOString(), version: VER, source: { commit: await git('rev-parse', 'HEAD'), dirty: (await git('status', '--porcelain', '--untracked-files=no')) !== '' }, readme: 'templates/tarball-app/README.md#bizcity:quickstart', commands, ...(artifact ? { release: artifact.tag, artifact } : {}), substitution: artifact ? `none: every line ran as written against the published GitHub Release ${artifact.tag}; before the runs its assets were downloaded once and checked against the release digest and SHA256SUMS (not counted).` : 'the release URL of the CLI tarball in step 2 is replaced by the tarball just packed, and `--core-from <packed folder>` is added to `bizcity init`, so the core packages come from the same packed files instead of a published GitHub Release. Every other line runs as written; `DATABASE_URL` is the new empty database of the run.', machine: await machine(o.adminUrl), packSeconds, ...(o.acceptPreFixRoleWarn ? { preFixRoleWarn: PRE_FIX_ROLE_WARN } : {}), modes: {} };
  const stopConditions = o.conditions ? watchConditions(o.conditions) : null; // [2026-12-30 09:12 PM Johnny Chu - Chu Hoàng Anh] OB-L2-OB09R2-0918 (OB-L0 2026-12-30: measure under the not-quiet rule when other load cannot be stopped)
  const tag = (s) => s.replace(/[^a-z0-9_]/g, '');
  const warmCache = path.join(home, 'cache-warm');
  for (const mode of o.modes) {
    if (!['cold', 'warm'].includes(mode)) throw new Error(`mode ${mode}: cold | warm`);
    const runs = [];
    if (mode === 'warm') { // prime once, not counted
      if (!(await portFree(port))) throw new Error(`port ${port} is busy`);
      const w = path.join(home, 'warm-prime'); mkdirSync(w);
      const p = await oneRun({ commands, rel, dbUrl: await freshDb(o.adminUrl, tag('ob09r2_q_prime')), cache: warmCache, work: w, acceptPreFixRoleWarn: Boolean(o.acceptPreFixRoleWarn) });
      rep.warmPrime = p.ok ? { ok: true, total: p.total } : { ok: false, failedStep: p.failedStep, error: p.error };
    }
    for (let i = 0; i < o.runs; i++) {
      if (!(await portFree(port))) { runs.push({ ok: false, failedStep: 'setup', error: `port ${port} is busy`, steps: {} }); continue; }
      const w = path.join(home, `${mode}-${i + 1}`); mkdirSync(w);
      const cache = mode === 'cold' ? path.join(home, `cache-cold-${i + 1}`) : warmCache;
      const r = await oneRun({ commands, rel, dbUrl: await freshDb(o.adminUrl, tag(`ob09r2_q_${mode}_${i + 1}`)), cache, work: w, acceptPreFixRoleWarn: Boolean(o.acceptPreFixRoleWarn) });
      console.error(`${mode} ${i + 1}/${o.runs}: ${r.ok ? `${r.total} s` : `FAILED at ${r.failedStep}: ${r.error}`}`);
      runs.push(r);
    }
    rep.modes[mode] = { note: mode === 'cold' ? 'A new empty npm cache folder each run (`npm_config_cache`): every registry package is downloaded.' : 'One npm cache folder shared by the runs, filled by one uncounted priming run first.', runs, summary: summary(runs) };
  }
  if (stopConditions) rep.conditions = await stopConditions();
  mkdirSync(path.dirname(o.out), { recursive: true });
  writeFileSync(`${o.out}.json`, `${JSON.stringify(rep, null, 2)}\n`);
  writeFileSync(`${o.out}.md`, markdown(rep));
  rmSync(home, { recursive: true, force: true });
  console.log(`wrote ${o.out}.json and ${o.out}.md`);
  for (const [m, x] of Object.entries(rep.modes)) console.log(`${m}: ${x.summary.passed}/${x.summary.runs} passed · median total ${x.summary.median.total ?? '—'} s · max ${x.summary.max.total ?? '—'} s`);
  if (Object.values(rep.modes).some((x) => x.summary.failed)) process.exitCode = 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
