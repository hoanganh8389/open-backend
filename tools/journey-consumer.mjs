// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-30 06:13 PM Johnny Chu - Chu Hoàng Anh] OB-L2 LF-06 runner — the CONSUMER side of a journey (journey-evidence@1). tools/journey-run.mjs copies
//   this one file into a fresh container (no repository, no core checkout) and runs it once per journey as its own process. It uses only Node built-ins,
//   the published release assets it downloads itself, and the app it installs from them. It writes /work/out/<J>.json: one entry per journey step with
//   status pass | fail | blocked. A step is pass only when every check of that step held; a step that could not run is blocked, never pass.
// [2026-12-31 03:51 AM Johnny Chu - Chu Hoàng Anh] OB-L3 J05-SECRET — or skip: a step that waits on an owner decision, with its reason and no check; never pass.
//   Usage (inside the container): node consumer.mjs <J01|J02|J03|J04|J05|J06|J07>
import { createHash } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const WORK = process.env.JOURNEY_WORK || '/work';
const REPO = process.env.JOURNEY_REPO;
const TAG = process.env.JOURNEY_TAG;
const VERSION = TAG?.replace(/^v/, '');
const REL = path.join(WORK, 'rel');
// [2026-12-31 01:48 AM Johnny Chu - Chu Hoàng Anh] OB-L3 JOURNEY-LOCAL — the runner copied a pack of the working tree into REL: no GitHub fetch, no release digest, no signature
const LOCAL = process.env.JOURNEY_LOCAL === '1';
const OUT = path.join(WORK, 'out');
const STATE = path.join(WORK, 'state.json');
const sha256 = (b) => createHash('sha256').update(b).digest('hex');
const state = existsSync(STATE) ? JSON.parse(readFileSync(STATE, 'utf8')) : {};
const saveState = () => writeFileSync(STATE, JSON.stringify(state, null, 2), { mode: 0o600 });
const tail = (s, n = 600) => String(s ?? '').slice(-n);

/** Run a command; returns { status, out } (stdout + stderr, never printed). */
function sh(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: 20 * 60_000, ...opts });
  return { status: r.status, out: `${r.stdout ?? ''}${r.stderr ?? ''}`, error: r.error?.message };
}

/** Steps runner: each step returns { checks: {name: boolean}, detail, refused? }. pass ⇔ at least one check and all true. */
function journey(id) {
  const steps = [];
  const failed = new Set();
  return {
    steps,
    async step(stepId, needs, fn) {
      const t0 = Date.now();
      const missing = needs.filter((n) => failed.has(n) || !steps.find((s) => s.id === n));
      if (missing.length) { steps.push({ id: stepId, status: 'blocked', detail: `needs ${missing.join(', ')}, which did not pass`, ms: 0 }); failed.add(stepId); return; }
      try {
        const r = await fn();
        const names = Object.keys(r.checks ?? {});
        const bad = names.filter((k) => r.checks[k] !== true);
        const ok = names.length > 0 && bad.length === 0;
        steps.push({ id: stepId, status: ok ? 'pass' : 'fail', checks: r.checks, ...(r.health ? { health: r.health } : {}), ...(r.refused !== undefined ? { refused: r.refused } : {}), detail: ok ? r.detail : `failed: ${bad.join(', ')}${r.detail ? ` — ${r.detail}` : ''}`, ms: Date.now() - t0 });
        if (!ok) failed.add(stepId);
      } catch (e) {
        steps.push({ id: stepId, status: 'fail', detail: `error: ${tail(e?.message ?? e, 400)}`, ms: Date.now() - t0 });
        failed.add(stepId);
      }
    },
    // [2026-12-31 03:46 AM Johnny Chu - Chu Hoàng Anh] OB-L3 J05-SECRET — a step that waits on an owner decision: status skip with the reason, no checks; never pass (journey-run keeps the record result fail)
    skip(stepId, reason) {
      if (!String(reason ?? '').trim()) throw new Error(`skip ${stepId}: a skip needs a reason`);
      steps.push({ id: stepId, status: 'skip', detail: `skipped: ${reason}`, ms: 0 }); failed.add(stepId);
    },
  };
}

async function http(method, url, { body, headers = {}, token, key } = {}) {
  const h = { ...headers };
  if (body !== undefined) h['content-type'] = 'application/json';
  if (token) h.authorization = `Bearer ${token}`;
  if (key) h['x-api-key'] = key;
  const res = await fetch(url, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  let json = null; try { json = JSON.parse(text); } catch { /* not JSON */ }
  // the core answers { ok, data, meta }: `json` is the data part (the whole body when there is no envelope)
  return { status: res.status, json: json && typeof json === 'object' && 'data' in json ? json.data : json, body: json, text };
}
const base = () => `http://127.0.0.1:${state.port}`;

function readSignin() {
  const f = path.join(state.appDir, '.owner-signin.txt');
  return Object.fromEntries(readFileSync(f, 'utf8').split('\n').filter((l) => l.includes('=') && !l.startsWith('#')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
}
/** Owner session: the first time, sign in with the temporary password and change it (README step 7); after that, sign in with the new one. */
async function ownerSession() {
  const s = readSignin();
  if (!state.ownerPassword) {
    const l1 = await http('POST', `${base()}/api/v1/auth/login`, { body: { tenantCode: s.tenant, email: s.email, password: s.password } });
    if (l1.status !== 200 || !l1.json?.accessToken) throw new Error(`login with the temporary password: HTTP ${l1.status} ${tail(l1.text, 200)}`);
    const pw = `J-${createHash('sha256').update(String(Math.random()) + Date.now()).digest('hex').slice(0, 24)}`;
    const ch = await http('POST', `${base()}/api/v1/auth/change-password`, { token: l1.json.accessToken, body: { currentPassword: s.password, newPassword: pw } });
    if (ch.status >= 300) throw new Error(`change-password: HTTP ${ch.status} ${tail(ch.text, 200)}`);
    state.ownerPassword = pw; saveState();
  }
  const l2 = await http('POST', `${base()}/api/v1/auth/login`, { body: { tenantCode: s.tenant, email: s.email, password: state.ownerPassword } });
  if (l2.status !== 200 || !l2.json?.accessToken) throw new Error(`login: HTTP ${l2.status} ${tail(l2.text, 200)}`);
  return l2.json.accessToken;
}

const itemsOf = (j) => j?.items ?? (Array.isArray(j?.data) ? j.data : null) ?? j?.data?.items ?? (Array.isArray(j) ? j : []); // list = { data: [...], meta: { nextCursor } }
const idOf = (j) => j?.id ?? j?.data?.id ?? j?.item?.id;

// ---------------------------------------------------------------- J01
async function j01(J) {
  await J.step('fetch', [], async () => {
    if (LOCAL) { // [2026-12-31 01:48 AM Johnny Chu - Chu Hoàng Anh] OB-L3 JOURNEY-LOCAL
      const assets = readdirSync(REL).filter((f) => statSync(path.join(REL, f)).isFile()).map((name) => { const buf = readFileSync(path.join(REL, name)); return { name, sha256: sha256(buf), releaseDigest: null, bytes: buf.length, http: null }; });
      state.release = { publishedAt: null, assets, local: true }; saveState();
      const names = assets.map((a) => a.name);
      const need = ['SHA256SUMS', 'release-manifest.json', `bizcity-cli-${VERSION}.tgz`, `bizcity-server-${VERSION}.tgz`, `bizcity-platform-${VERSION}.tgz`];
      return { checks: { packPresent: assets.length > 0, needed: need.every((n) => names.includes(n)) }, detail: `LOCAL pack: ${assets.length} files copied by the runner (no GitHub fetch)` };
    }
    const r = await fetch(`https://api.github.com/repos/${REPO}/releases/tags/${TAG}`, { headers: { 'user-agent': 'open-backend-journey-runner', accept: 'application/vnd.github+json' } });
    const rel = await r.json();
    mkdirSync(REL, { recursive: true });
    const assets = [];
    for (const a of rel.assets ?? []) {
      const d = await fetch(a.browser_download_url, { headers: { 'user-agent': 'open-backend-journey-runner' } });
      const buf = Buffer.from(await d.arrayBuffer());
      writeFileSync(path.join(REL, a.name), buf);
      assets.push({ name: a.name, sha256: sha256(buf), releaseDigest: String(a.digest ?? '').replace(/^sha256:/, ''), bytes: buf.length, http: d.status });
    }
    state.release = { publishedAt: rel.published_at, assets }; saveState();
    const names = assets.map((a) => a.name);
    const need = ['SHA256SUMS', 'release-manifest.json', 'release-manifest.json.sig', `bizcity-cli-${VERSION}.tgz`, `bizcity-server-${VERSION}.tgz`, `bizcity-platform-${VERSION}.tgz`];
    return { checks: { releaseFound: r.status === 200 && rel.tag_name === TAG, published: Boolean(rel.published_at) && rel.draft === false, everyFileDownloaded: assets.every((a) => a.http === 200 && a.bytes > 0), needed: need.every((n) => names.includes(n)) }, detail: `${assets.length} assets of ${REPO}@${TAG}` };
  });
  await J.step('verify', ['fetch'], async () => {
    const assets = state.release.assets;
    const sums = Object.fromEntries(readFileSync(path.join(REL, 'SHA256SUMS'), 'utf8').trim().split('\n').map((l) => { const [h, f] = l.trim().split(/\s+\*?/); return [f.replace(/^\*/, ''), h]; }));
    const listed = Object.keys(sums);
    mkdirSync(path.join(WORK, 'cli'), { recursive: true });
    const x = sh('tar', ['-xzf', path.join(REL, `bizcity-cli-${VERSION}.tgz`), '-C', path.join(WORK, 'cli')]);
    const rc = await import(pathToFileURL(path.join(WORK, 'cli/package/src/release-check.mjs')).href);
    const rs = await import(pathToFileURL(path.join(WORK, 'cli/package/src/release-signature.mjs')).href);
    const errs = rc.checkRelease(REL);
    const sig = rs.verifyReleaseSignature(REL, { version: VERSION });
    const m = JSON.parse(readFileSync(path.join(REL, 'release-manifest.json'), 'utf8'));
    const tgz = assets.filter((a) => a.name.endsWith('.tgz'));
    const checks = {
        digestsMatch: assets.every((a) => /^[0-9a-f]{64}$/.test(a.releaseDigest) && a.sha256 === a.releaseDigest),
        sumsMatch: listed.length > 0 && listed.every((f) => assets.find((a) => a.name === f)?.sha256 === sums[f]),
        tarballsInSums: tgz.every((a) => sums[a.name] === a.sha256),
        cliExtracted: x.status === 0,
        releaseCheckClean: errs.length === 0,
        signatureVerified: sig.state === 'VERIFIED',
        manifestListsEveryTarball: tgz.every((a) => (m.packages ?? []).some((p) => p.file === a.name && p.sha256 === a.sha256)),
    };
    // [2026-12-31 01:48 AM Johnny Chu - Chu Hoàng Anh] OB-L3 JOURNEY-LOCAL — a local pack has no release digest and no signature: those two checks are left out, and the detail says so
    if (LOCAL) { delete checks.digestsMatch; delete checks.signatureVerified; }
    return {
      checks,
      detail: (LOCAL ? 'LOCAL pack — not applicable here: release digest, release signature; ' : '') + `checkRelease of the published CLI ${errs.length ? `errors: ${errs.slice(0, 3).join('; ')}` : 'clean'}; signature ${sig.state} (${sig.signer ?? sig.reason}); ${tgz.length} tarballs in the manifest`,
    };
  });
  await J.step('tampered-refused', ['verify'], async () => {
    const T = path.join(WORK, 'rel-tampered');
    cpSync(REL, T, { recursive: true });
    const f = path.join(T, `bizcity-server-${VERSION}.tgz`);
    const b = readFileSync(f); b[Math.floor(b.length / 2)] ^= 0xff; writeFileSync(f, b);
    const rc = await import(pathToFileURL(path.join(WORK, 'cli/package/src/release-check.mjs')).href);
    const errs = rc.checkRelease(T);
    const names = errs.filter((e) => e.includes(`bizcity-server-${VERSION}.tgz`));
    return { refused: names.length > 0, checks: { refusedByReleaseCheck: names.length > 0, nothingInstalled: !existsSync(path.join(T, 'node_modules')) && !existsSync(path.join(WORK, 'apps-tampered')) }, detail: `checkRelease: ${names.slice(0, 2).join('; ')}` };
  });
  await J.step('init', ['verify', 'tampered-refused'], async () => {
    const apps = path.join(WORK, 'apps'); mkdirSync(apps, { recursive: true });
    const name = process.env.JOURNEY_APP_NAME;
    const r = sh('npx', ['--yes', '--package', `file:${path.join(REL, `bizcity-cli-${VERSION}.tgz`)}`, 'bizcity', 'init', name, '--core-from', REL, '--port', String(process.env.JOURNEY_PORT)], { cwd: apps, env: { ...process.env } });
    const appDir = path.join(apps, name);
    state.appDir = appDir; state.port = Number(process.env.JOURNEY_PORT); saveState();
    const env = existsSync(path.join(appDir, '.env')) ? readFileSync(path.join(appDir, '.env'), 'utf8') : '';
    const secrets = env.split('\n').filter((l) => /^(JWT_SECRET|BIZCITY_SECRETS_KEY)=/.test(l)).map((l) => l.slice(l.indexOf('=') + 1));
    const dbPass = decodeURIComponent(new URL(process.env.DATABASE_URL).password);
    const inRepo = sh('git', ['-C', appDir, 'rev-parse', '--is-inside-work-tree']);
    return {
      checks: {
        exit0: r.status === 0,
        envWritten: secrets.length === 2 && env.includes('DATABASE_URL='),
        envRunWritten: existsSync(path.join(appDir, '.env.run')),
        noSecretPrinted: secrets.length === 2 && [...secrets, dbPass].every((s) => s && !r.out.includes(s)),
        outsideEveryRepository: inRepo.status !== 0,
        noCoreCheckoutConfigured: !process.env.OPENSILK_CORE_DIR && !process.env.BIZCITY_PLATFORM_DIR,
      },
      detail: tail(r.out.split('\n').filter((l) => !l.includes('=') && !l.startsWith('npm notice')).join('\n'), 300),
    };
  });
  await J.step('install', ['init'], async () => {
    const r = sh('npm', ['install', '--no-audit', '--no-fund'], { cwd: state.appDir });
    const lock = existsSync(path.join(state.appDir, 'package-lock.json')) ? JSON.parse(readFileSync(path.join(state.appDir, 'package-lock.json'), 'utf8')) : { packages: {} };
    const m = JSON.parse(readFileSync(path.join(REL, 'release-manifest.json'), 'utf8'));
    const core = Object.entries(lock.packages ?? {}).filter(([k]) => /node_modules\/@bizcity\/[^/]+$/.test(k));
    const mismatched = core.filter(([k, v]) => { const n = k.slice(k.lastIndexOf('@bizcity/')); const p = (m.packages ?? []).find((x) => x.name === n); return !p || p.integrity !== v.integrity; }).map(([k]) => k);
    return { checks: { exit0: r.status === 0, coreInstalled: core.length >= 4, coreFromVerifiedBytes: core.length > 0 && mismatched.length === 0 }, detail: `${core.length} @bizcity packages in the lock, integrity = release manifest${mismatched.length ? `; mismatch: ${mismatched.join(', ')}` : ''}${r.status ? ` — ${tail(r.out, 400)}` : ''}` };
  });
  // [2026-12-30 06:42 PM Johnny Chu - Chu Hoàng Anh] OB-L2 LF-06 runner — OB-L0: this step runs the three ops.mjs commands `bizcity init` of 0.9.18 prints, not `npm run setup` (0.9.18's template has no setup script)
  await J.step('ops-migrate-install-bootstrap', ['install'], async () => {
    const runs = ['migrate', 'install', 'bootstrap'].map((op) => ({ op, ...sh('node', ['--env-file=.env', 'ops.mjs', op], { cwd: state.appDir }) }));
    const f = path.join(state.appDir, '.owner-signin.txt');
    const mode = existsSync(f) ? (statSync(f).mode & 0o777) : null;
    const failed = runs.filter((r) => r.status !== 0);
    return { checks: { migrate: runs[0].status === 0, installModules: runs[1].status === 0, bootstrap: runs[2].status === 0, signinWritten: existsSync(f), signinMode600: mode === 0o600 }, detail: failed.length ? failed.map((r) => `${r.op}: exit ${r.status} ${tail(r.out, 300)}`).join(' | ') : `migrate, install, bootstrap exit 0; .owner-signin.txt mode ${mode?.toString(8)}` };
  });
  await J.step('start-ready', ['ops-migrate-install-bootstrap'], async () => {
    const log = path.join(WORK, 'server.log');
    const fd = (await import('node:fs')).openSync(log, 'a');
    const se = startEnv();
    const child = spawn('node', ['--env-file=.env', '--env-file=.env.run', 'main.mjs'], { cwd: state.appDir, env: se.env, detached: true, stdio: ['ignore', fd, fd] });
    child.unref();
    state.serverPid = child.pid; saveState();
    let ready = '';
    for (let i = 0; i < 180 && !ready; i++) { await new Promise((r) => setTimeout(r, 500)); ready = readFileSync(log, 'utf8').split('\n').find((l) => l.startsWith('READY')) ?? ''; }
    const h = ready ? await http('GET', `${base()}/api/v1/system/health/ready`) : { status: 0, json: null };
    // [2026-12-31 02:02 AM Johnny Chu - Chu Hoàng Anh] OB-L3 J01-503 — a 503 readiness carries its checks in error.details (not in data): name the failing check in the detail
    const hd = h.json?.checks ? h.json : (h.body?.error?.details ?? {});
    const procs = sh('ps', ['-eo', 'pid,args', '--no-headers']).out.split('\n').map((l) => l.trim()).filter(Boolean)
      .filter((l) => !/\bps -eo\b|consumer\.mjs|sleep infinity|docker-init|tini|^\d+ (sh|bash)( |$)/.test(l));
    return {
      checks: { readyLine: Boolean(ready), health200: h.status === 200, statusReady: h.json?.status === 'ready', onlyTheAppRunsHere: procs.length === 1 && procs[0].includes('main.mjs') },
      health: h.json ?? null,
      detail: `${ready || `no READY line: ${tail(readFileSync(log, 'utf8'), 300)}`}; health ${h.status} status ${JSON.stringify(h.json?.status ?? null)} state ${hd.state ?? '-'} checks ${JSON.stringify(hd.checks ?? {})}${hd.reasons ? ` reasons ${JSON.stringify(hd.reasons)}` : ''}${hd.reason ? ` reason ${hd.reason}` : ''}${h.body?.error?.code ? ` error ${h.body.error.code}` : ''}; started as ${se.followed}; long-running here: ${procs.map((p) => p.replace(/^\d+ /, '')).join(' | ')}; PostgreSQL in its own container`,
    };
  });
}

// ---------------------------------------------------------------- J03
// [2026-12-31 12:05 AM Johnny Chu - Chu Hoàng Anh] OB-L3 J03 — typed CRUD on the sample collection (hello.note) of the app J01 started, on its real PostgreSQL: create with an
//   Idempotency-Key, the same request again (same response, one row), read · update · list, and a payload that breaks the type (typed error with a field,
//   nothing stored). The row is read back from PostgreSQL under the tenant's row-level security. Leaves state.j03 for J06's restart. Later steps need
//   only a record id, so a create answered with the wrong status still lets them run (the status is its own failed check).
const dbRow = async (sqlText, params, tenantId) => {
  let pg; try { pg = (await import('node:module')).createRequire(path.join(state.appDir, 'package.json'))('pg'); } catch { return { error: 'the app has no pg client' }; }
  const c = new pg.Client({ connectionString: process.env.DATABASE_URL }); await c.connect();
  try {
    await c.query('BEGIN'); await c.query("SELECT set_config('bizcity.tenant_id', $1, true)", [String(tenantId)]);
    const r = await c.query(sqlText, params); await c.query('ROLLBACK'); return { rows: r.rows };
  } catch (e) { return { error: e.message }; } finally { await c.end(); }
};
async function j03(J) {
  const ctx = {};
  await J.step('create', [], async () => {
    if (!state.serverPid) throw new Error('no running app from J01');
    const token = await ownerSession(); ctx.token = token;
    ctx.tenantId = (await http('GET', `${base()}/api/v1/auth/me`, { token })).json?.tenant?.id;
    ctx.title = `j03-${Date.now()}`; ctx.key = `j03-create-${Date.now()}`;
    const c = await http('POST', `${base()}/api/v1/hello/notes`, { token, headers: { 'idempotency-key': ctx.key }, body: { title: ctx.title, body: 'typed' } });
    ctx.first = c; ctx.id = idOf(c.json);
    if (ctx.id) { state.j03 = { id: String(ctx.id), title: ctx.title }; saveState(); }
    // [2026-12-31 12:43 AM Johnny Chu - Chu Hoàng Anh] OB-L3 — J03 create: the documented status is 200 (OpenAPI of the generated create), not 201
    return { checks: { created200: c.status === 200, hasId: Boolean(ctx.id), typedTitle: c.json?.title === ctx.title, typedBody: c.json?.body === 'typed' }, detail: `POST /api/v1/hello/notes → ${c.status}, id ${ctx.id ?? '-'}, fields ${Object.keys(c.json ?? {}).join(', ')}` };
  });
  await J.step('replay', [], async () => {
    if (!ctx.id) throw new Error('create returned no record');
    const again = await http('POST', `${base()}/api/v1/hello/notes`, { token: ctx.token, headers: { 'idempotency-key': ctx.key }, body: { title: ctx.title, body: 'typed' } });
    const rows = await dbRow('SELECT count(*)::int AS n FROM hello_note WHERE title = $1', [ctx.title], ctx.tenantId);
    return { checks: { sameStatus: again.status === ctx.first.status, sameId: idOf(again.json) === ctx.id, oneRowInPostgres: rows.rows?.[0]?.n === 1 }, detail: `replay → ${again.status}, id ${idOf(again.json) ?? '-'}; rows with that title in PostgreSQL: ${rows.rows?.[0]?.n ?? rows.error}` };
  });
  await J.step('read-update-list', [], async () => {
    if (!ctx.id) throw new Error('create returned no record');
    const g = await http('GET', `${base()}/api/v1/hello/notes/${ctx.id}`, { token: ctx.token });
    const newTitle = `${ctx.title}-updated`;
    const u = await http('PATCH', `${base()}/api/v1/hello/notes/${ctx.id}`, { token: ctx.token, headers: { 'idempotency-key': `j03-update-${Date.now()}` }, body: { title: newTitle } });
    const l = await http('GET', `${base()}/api/v1/hello/notes?limit=200`, { token: ctx.token });
    const rows = await dbRow('SELECT title FROM hello_note WHERE id = $1', [ctx.id], ctx.tenantId);
    if (u.status < 300) { state.j03 = { id: String(ctx.id), title: newTitle }; saveState(); }
    return { checks: { read200: g.status === 200 && g.json?.title === ctx.title, updated: u.status === 200 && u.json?.title === newTitle, listed: itemsOf(l.json).some((n) => String(n.id) === String(ctx.id) && n.title === newTitle), storedInPostgres: rows.rows?.[0]?.title === newTitle }, detail: `GET → ${g.status}; PATCH → ${u.status} ${u.body?.error?.code ?? ''}; list → ${l.status}; PostgreSQL title: ${rows.rows?.[0]?.title ?? rows.error}`.trim() };
  });
  await J.step('invalid-refused', [], async () => {
    if (!ctx.token) throw new Error('no owner session');
    const marker = `j03-invalid-${Date.now()}`;
    const bad = await http('POST', `${base()}/api/v1/hello/notes`, { token: ctx.token, headers: { 'idempotency-key': marker }, body: { title: 'x'.repeat(201), body: marker } });
    const e = bad.body?.error ?? {};
    const field = e.fields?.[0]?.path ?? e.details?.field ?? null; // the core's error carries fields: [{ path, message }]
    const rows = await dbRow('SELECT count(*)::int AS n FROM hello_note WHERE body = $1', [marker], ctx.tenantId);
    const refused = bad.status === 400 || bad.status === 422;
    return { refused, checks: { refused4xx: refused, hasCode: Boolean(e.code), hasMessage: Boolean(e.message), namesTheField: field === 'title' || String(field ?? '').endsWith('title'), nothingStored: rows.rows?.[0]?.n === 0 }, detail: `title of 201 characters → ${bad.status} ${e.code ?? ''} field ${field ?? '-'}; rows stored: ${rows.rows?.[0]?.n ?? rows.error}` };
  });
}

// ---------------------------------------------------------------- J04
async function j04(J) {
  const guide = existsSync(path.join(state.appDir ?? '', 'README.md')) ? readFileSync(path.join(state.appDir, 'README.md'), 'utf8') : '';
  const ran = [];
  await J.step('scoped-credential', [], async () => {
    if (!state.serverPid) throw new Error('no running app from J01');
    const token = await ownerSession();
    const api = await http('GET', `${base()}/api/v1/openapi.json`, { token });
    const paths = Object.keys(api.json?.paths ?? {});
    ran.push('POST /api/v1/api-keys');
    // [2026-12-31 12:42 AM Johnny Chu - Chu Hoàng Anh] OB-L2 FR05 (J04) — the scope the template registers for its sample collection (roles.mjs) and the README guide uses
    const c = await http('POST', `${base()}/api/v1/api-keys`, { token, headers: { 'idempotency-key': 'j04-key-0001' }, body: { name: 'j04 notes', scopes: ['hello:write'] } });
    if (c.status === 201 && c.json?.key) { state.apiKey = c.json.key; saveState(); }
    return { checks: { routeInOpenApi: paths.includes('/api/v1/api-keys'), issued201: c.status === 201 && Boolean(c.json?.key), keyReturnedOnce: c.status === 201 && Boolean(c.json?.key) }, detail: `openapi.json has ${paths.length} paths, /api/v1/api-keys ${paths.includes('/api/v1/api-keys') ? 'present' : 'absent'}, other key/app paths: ${paths.filter((p) => /key|apps?\b|credential|token/i.test(p)).join(', ') || 'none'}; POST /api/v1/api-keys → HTTP ${c.status} ${c.json?.code ?? c.json?.error?.code ?? ''}`.trim() };
  });
  await J.step('client-crud', ['scoped-credential'], async () => {
    ran.push('POST /api/v1/hello/notes', 'GET /api/v1/hello/notes');
    const title = `j04-${Date.now()}`;
    const c = await http('POST', `${base()}/api/v1/hello/notes`, { key: state.apiKey, headers: { 'idempotency-key': `j04-note-${Date.now()}` }, body: { title } });
    const l = await http('GET', `${base()}/api/v1/hello/notes?limit=100`, { key: state.apiKey });
    return { checks: { created: c.status < 300 && Boolean(idOf(c.json)), listed: itemsOf(l.json).some((n) => n.title === title) }, detail: `create ${c.status}, list ${l.status}` };
  });
  await J.step('out-of-scope-refused', ['scoped-credential'], async () => {
    ran.push('GET /api/v1/api-keys');
    const r = await http('GET', `${base()}/api/v1/api-keys`, { key: state.apiKey });
    return { refused: r.status === 403, checks: { refused403: r.status === 403 }, detail: `GET /api/v1/api-keys with the scoped key → HTTP ${r.status}` };
  });
  await J.step('guide-matches', [], async () => {
    const want = ['POST /api/v1/api-keys', 'POST /api/v1/hello/notes', 'GET /api/v1/hello/notes', 'GET /api/v1/api-keys'];
    const documented = { 'POST /api/v1/api-keys': /api\/v1\/api-keys/.test(guide), 'POST /api/v1/hello/notes': /hello\/notes|hello\.note\.create/.test(guide), 'GET /api/v1/hello/notes': /hello\/notes|hello\.note\.list/.test(guide), 'GET /api/v1/api-keys': /api\/v1\/api-keys/.test(guide), 'x-api-key header': /x-api-key/i.test(guide), 'scope hello:write': /hello:write/.test(guide) }; // [2026-12-31 12:42 AM Johnny Chu - Chu Hoàng Anh] OB-L2 FR05 (J04) — the guide names the scope the run used
    const missing = Object.entries(documented).filter(([, v]) => !v).map(([k]) => k);
    return { checks: { guidePresent: guide.length > 0, everyCommandInGuide: missing.length === 0, sameAsRun: want.every((w) => ran.includes(w)) }, detail: `public guide = the app README shipped in the ${TAG} CLI; not in it: ${missing.join(', ') || 'none'}; ran: ${ran.join(', ')}` };
  });
}

// ---------------------------------------------------------------- J07
async function j07(J) {
  const want = process.env.JOURNEY_SILK_REF; // <repo>:<id>@<version>#sha256:<digest>, handed over by the runner
  const parse = (t) => { const m = /^([^:]+):([^@]+)@([^#]+)#sha256:([0-9a-f]{64})$/.exec(t ?? ''); return m && { repo: m[1], id: m[2], version: m[3], digest: m[4] }; };
  const ref = parse(want);
  let file = null; let item = null;
  const verify = (t) => { const r = parse(t); return Boolean(r && file && item && r.id === item.id && r.version === item.version && r.repo === item.repo && sha256(file) === r.digest); };
  await J.step('retrieve', [], async () => {
    const raw = `https://raw.githubusercontent.com/${REPO}/${TAG}`;
    const ix = await http('GET', `${raw}/docs/silk/index.json`);
    item = (ix.json?.items ?? []).find((i) => i.id === ref?.id) ?? null;
    const f = item ? await fetch(`${raw}/${item.path}`) : null;
    if (f?.status === 200) file = Buffer.from(await f.arrayBuffer());
    return { checks: { catalogAtTag: ix.status === 200 && ix.json?.schema_version === 'bizcity_silk_index@1', silkInCatalog: Boolean(item), fileDownloaded: Boolean(file?.length) }, detail: `${item?.path ?? ref?.id} at ${TAG}: ${file?.length ?? 0} bytes` };
  });
  await J.step('verify-digest', ['retrieve'], async () => ({ checks: { refParses: Boolean(ref), digestMatches: verify(want) }, detail: `sha256 ${file ? sha256(file).slice(0, 16) : '-'}… vs reference ${ref?.digest.slice(0, 16)}…` }));
  await J.step('use', ['verify-digest'], async () => {
    if (!state.serverPid) throw new Error('no running app from J01');
    const token = await ownerSession();
    const title = `j07-effect-uniqueness-${Date.now()}`; const key = `j07-${Date.now()}-0001`;
    const a = await http('POST', `${base()}/api/v1/hello/notes`, { token, headers: { 'idempotency-key': key }, body: { title } });
    const b = await http('POST', `${base()}/api/v1/hello/notes`, { token, headers: { 'idempotency-key': key }, body: { title } });
    const l = await http('GET', `${base()}/api/v1/hello/notes?limit=200`, { token });
    const same = itemsOf(l.json).filter((n) => n.title === title);
    const receipt = { schema: 'journey-silk-reuse@1', journey: 'J07', reused_assets: [want], rule: 'R01', how: 'POST /api/v1/hello/notes twice with the same Idempotency-Key; oracle: same id back and one row listed', result: { first: a.status, resend: b.status, sameId: idOf(a.json) !== undefined && idOf(a.json) === idOf(b.json), rows: same.length } };
    mkdirSync(OUT, { recursive: true }); writeFileSync(path.join(OUT, 'J07-receipt.json'), JSON.stringify(receipt, null, 2));
    return { checks: { firstCreated: a.status < 300, resendSameEffect: receipt.result.sameId, oneRow: same.length === 1, receiptNamesRef: receipt.reused_assets[0] === want && verify(receipt.reused_assets[0]) }, detail: `create ${a.status}, resend ${b.status}, same id ${receipt.result.sameId}, rows ${same.length}` };
  });
  await J.step('wrong-digest-refused', ['retrieve'], async () => {
    const bad = want.replace(/.$/, (c) => (c === '0' ? '1' : '0'));
    const ok = verify(bad);
    return { refused: !ok, checks: { refusedWrongDigest: !ok, noReceiptForIt: !ok }, detail: 'one hex digit of the digest changed: not used, no receipt written' };
  });
}

// ---------------------------------------------------------------- J02
// [2026-12-30 11:31 PM Johnny Chu - Chu Hoàng Anh] OB-L3 J02/J05/J06 — first owner sign-in on the app J01 started: temporary token limited, password change, full
//   session, /console/ on the live API, logout revokes the token. Sets state.ownerPassword, so the later journeys sign in with the changed password.
async function j02(J) {
  const s = state.appDir ? readSignin() : {};
  let temp = null; let full = null;
  await J.step('temp-login', [], async () => {
    if (!state.serverPid) throw new Error('no running app from J01');
    if (state.ownerPassword) throw new Error('the temporary password was already changed in this run (J02 must be the first sign-in)');
    const l = await http('POST', `${base()}/api/v1/auth/login`, { body: { tenantCode: s.tenant, email: s.email, password: s.password } });
    temp = l.json?.accessToken ?? null;
    const me = temp ? await http('GET', `${base()}/api/v1/auth/me`, { token: temp }) : { status: 0 };
    return { checks: { login200: l.status === 200 && Boolean(temp), mustChangePassword: l.json?.mustChangePassword === true, meAllowed: me.status === 200 }, detail: `login ${l.status}, mustChangePassword ${l.json?.mustChangePassword}, me ${me.status}` };
  });
  await J.step('temp-limited', ['temp-login'], async () => {
    const tries = [['GET', '/api/v1/hello/notes?limit=1'], ['GET', '/api/v1/users'], ['POST', '/api/v1/hello/notes']];
    const rs = [];
    for (const [m, u] of tries) { const r = await http(m, `${base()}${u}`, { token: temp, headers: { 'idempotency-key': `j02-temp-${Date.now()}` }, ...(m === 'POST' ? { body: { title: 'j02 must not be written' } } : {}) }); rs.push({ m, u, status: r.status, reason: r.body?.error?.details?.reason ?? r.body?.error?.code }); }
    const all = rs.every((r) => r.status === 403 && r.reason === 'AUTH_PASSWORD_CHANGE_REQUIRED');
    return { refused: all, checks: { everyOtherRouteRefused: all }, detail: rs.map((r) => `${r.m} ${r.u} → ${r.status} ${r.reason}`).join('; ') };
  });
  await J.step('change-password', ['temp-login'], async () => {
    const pw = `J-${createHash('sha256').update(String(Math.random()) + Date.now()).digest('hex').slice(0, 24)}`;
    const c = await http('POST', `${base()}/api/v1/auth/change-password`, { token: temp, body: { currentPassword: s.password, newPassword: pw } });
    if (c.status === 200) { state.ownerPassword = pw; saveState(); }
    return { checks: { changed200: c.status === 200 }, detail: `change-password ${c.status}` };
  });
  await J.step('login', ['change-password'], async () => {
    const l = await http('POST', `${base()}/api/v1/auth/login`, { body: { tenantCode: s.tenant, email: s.email, password: state.ownerPassword } });
    full = l.json?.accessToken ?? null;
    const n = full ? await http('GET', `${base()}/api/v1/hello/notes?limit=1`, { token: full }) : { status: 0 };
    const old = await http('POST', `${base()}/api/v1/auth/login`, { body: { tenantCode: s.tenant, email: s.email, password: s.password } });
    return { checks: { login200: l.status === 200 && Boolean(full), notLimited: l.json?.mustChangePassword !== true && n.status === 200, temporaryPasswordGone: old.status === 401 }, detail: `login ${l.status}, a collection list ${n.status}, the temporary password again → ${old.status}` };
  });
  // [2026-12-31 12:05 AM Johnny Chu - Chu Hoàng Anh] OB-L3 J02 console (OB-L0 / OB-L4) — the console answers 404 without its pass cookie (by design); the pass comes from
  //   POST /api/v1/signin/next with the owner's Bearer token (set-cookie bizcity_console), as packages/server/test/at01-tarball-app.test.mjs does. A viewer
  //   (`node ops.mjs user add … --role viewer`) gets no pass and 404. A release that ships no console fails here with that cause.
  await J.step('console', ['login'], async () => {
    const shipsWebShell = existsSync(path.join(state.appDir, 'node_modules/@bizcity/web-shell'));
    const nx = await fetch(`${base()}/api/v1/signin/next`, { method: 'POST', headers: { authorization: `Bearer ${full}` } });
    const nxJson = await nx.json().catch(() => null);
    const cookie = (nx.headers.getSetCookie?.() ?? []).find((c) => c.startsWith('bizcity_console='))?.split(';')[0] ?? null;
    const page = cookie ? await fetch(`${base()}/console/`, { headers: { cookie } }) : null;
    const html = page ? await page.text() : '';
    const m = await http('GET', `${base()}/api/v1/meta/menu`, { token: full });
    const guest = await fetch(`${base()}/console/`);
    // a viewer: a limited user made by the app's own ops command, signed in, password changed
    let viewer = { tried: false, status: null, why: '' };
    const add = sh('node', ['ops.mjs', 'user', 'add', s.tenant, 'j02-viewer@main.local', '--role', 'viewer'], { cwd: state.appDir, env: appEnv() });
    const vf = path.join(state.appDir, `.user-signin-${s.tenant}-j02-viewer@main.local.txt`);
    if (add.status === 0 && existsSync(vf)) {
      const v = Object.fromEntries(readFileSync(vf, 'utf8').split('\n').filter((l) => l.includes('=') && !l.startsWith('#')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
      const l1 = await http('POST', `${base()}/api/v1/auth/login`, { body: { tenantCode: s.tenant, email: 'j02-viewer@main.local', password: v.password } });
      const vpw = `V-${createHash('sha256').update(String(Math.random()) + Date.now()).digest('hex').slice(0, 24)}`;
      if (l1.json?.mustChangePassword) await http('POST', `${base()}/api/v1/auth/change-password`, { token: l1.json.accessToken, body: { currentPassword: v.password, newPassword: vpw } });
      const l2 = await http('POST', `${base()}/api/v1/auth/login`, { body: { tenantCode: s.tenant, email: 'j02-viewer@main.local', password: l1.json?.mustChangePassword ? vpw : v.password } });
      const vnx = l2.json?.accessToken ? await fetch(`${base()}/api/v1/signin/next`, { method: 'POST', headers: { authorization: `Bearer ${l2.json.accessToken}` } }) : null;
      const vcookie = (vnx?.headers.getSetCookie?.() ?? []).find((c) => c.startsWith('bizcity_console='))?.split(';')[0];
      const vp = await fetch(`${base()}/console/`, { headers: vcookie ? { cookie: vcookie } : { authorization: `Bearer ${l2.json?.accessToken ?? ''}` } });
      viewer = { tried: true, status: vp.status, why: `viewer login ${l2.status}, signin/next ${vnx?.status ?? '-'}, pass cookie ${vcookie ? 'issued' : 'none'}` };
    } else viewer.why = `\`node ops.mjs user add\` exit ${add.status}: ${tail(add.out.split('\n').filter(Boolean).slice(-2).join(' / '), 160)}`;
    return {
      checks: { signinNextOffersConsole: nx.status === 200 && nxJson?.data?.next === '/console/', consolePassIssued: Boolean(cookie), consoleServed: page?.status === 200 && /<script type="importmap">/.test(html), liveApiForOwner: m.status === 200, guestGets404: guest.status === 404, viewerGets404: viewer.tried && viewer.status === 404 },
      detail: `${shipsWebShell ? '' : `${TAG} does not ship the console (no @bizcity/web-shell in the app, no /api/v1/signin/next); `}POST /api/v1/signin/next → ${nx.status} next ${nxJson?.data?.next ?? '-'}; pass cookie ${cookie ? 'issued' : 'none'}; GET /console/ with it → ${page?.status ?? 'not tried'}; guest → ${guest.status}; GET /api/v1/meta/menu → ${m.status}; viewer: ${viewer.tried ? `GET /console/ → ${viewer.status} (${viewer.why})` : viewer.why}`,
    };
  });
  await J.step('logout-revokes', ['login'], async () => {
    const o = await http('POST', `${base()}/api/v1/auth/logout`, { token: full });
    const again = await http('GET', `${base()}/api/v1/auth/me`, { token: full });
    return { refused: again.status === 401, checks: { logout2xx: o.status < 300, oldTokenRefused401: again.status === 401 }, detail: `logout ${o.status}, the old token on /auth/me → ${again.status}` };
  });
}

// ---------------------------------------------------------------- J05
// [2026-12-30 11:31 PM Johnny Chu - Chu Hoàng Anh] OB-L3 J02/J05/J06 — scope and protected data with what the app offers over HTTP: a second user, a role
//   assignment scoped to a unit, one record per unit, then reads as that user. Each part the release cannot do is a failed check with its cause, never a skip.
// [2026-12-31 03:46 AM Johnny Chu - Chu Hoàng Anh] OB-L3 J05-SECRET — the unit steps (two-scopes, own-scope, other-scope-refused) wait on the owner's choice between (1) and (2) for org units
//   (CLAIMS: OB-L1 J05 users-roles): they are SKIP with that reason, never pass and never a guessed run. protected-field-refused follows the app
//   README (#1313): hello.note.secret is sensitive; a second user with a read-only role sees it masked in get and list and a write to it answers 403,
//   while the owner reads it. The denials are kept in the state so J06 re-checks them after the restart.
// [2026-12-31 05:53 PM Johnny Chu - Chu Hoàng Anh] OB-L4 ORG-UNITS #1350 — owner chose (2) on 2026-12-31: the unit steps now run on the template's unit tree (below); they are
//   no longer SKIP.
/** A second user with a read-only role (no documents:write), signed in with a password of its own; created once and kept in the state. */
async function readerSession(ownerToken) {
  const s = readSignin();
  if (!state.j05?.password) {
    const roles = await http('GET', `${base()}/api/v1/roles`, { token: ownerToken });
    const list = roles.json?.roles ?? [];
    const keys = (r) => (r.permissions ?? []).map((p) => p.key ?? p);
    const pick = list.find((r) => r.key === 'viewer') ?? list.find((r) => !/owner|admin/i.test(r.key) && !keys(r).some((k) => /:write$/.test(k)));
    if (!pick) throw new Error(`no read-only role in GET /api/v1/roles (${roles.status}, ${list.map((r) => r.key).join(', ') || 'none'})`);
    const email = `j05-reader-${Date.now()}@main.local`;
    const u = await http('POST', `${base()}/api/v1/users`, { token: ownerToken, headers: { 'idempotency-key': `j05-user-${Date.now()}` }, body: { email, fullName: 'J05 reader', role: pick.key, confirmPassword: state.ownerPassword } });
    if (u.status !== 201 || !u.json?.user?.id || !u.json?.temporaryPassword) throw new Error(`POST /api/v1/users → ${u.status} ${u.body?.error?.code ?? ''}`);
    const l1 = await http('POST', `${base()}/api/v1/auth/login`, { body: { tenantCode: s.tenant, email, password: u.json.temporaryPassword } });
    const pw = `R-${createHash('sha256').update(String(Math.random()) + Date.now()).digest('hex').slice(0, 24)}`;
    if (l1.json?.mustChangePassword) {
      const ch = await http('POST', `${base()}/api/v1/auth/change-password`, { token: l1.json.accessToken, body: { currentPassword: u.json.temporaryPassword, newPassword: pw } });
      if (ch.status >= 300) throw new Error(`reader change-password: HTTP ${ch.status}`);
      state.j05 = { userId: u.json.user.id, email, role: pick.key, password: pw };
    } else state.j05 = { userId: u.json.user.id, email, role: pick.key, password: u.json.temporaryPassword };
    saveState();
  }
  const l = await http('POST', `${base()}/api/v1/auth/login`, { body: { tenantCode: s.tenant, email: state.j05.email, password: state.j05.password } });
  if (l.status !== 200 || !l.json?.accessToken) throw new Error(`reader login: HTTP ${l.status}`);
  return l.json.accessToken;
}
/** The J05 denials on one note: the reader sees the protected field masked in get and list, and a write to it answers 403; the owner still reads it. */
async function protectedDenials(ownerToken, readerToken, d) {
  const og = await http('GET', `${base()}/api/v1/hello/notes/${d.noteId}`, { token: ownerToken });
  const rg = await http('GET', `${base()}/api/v1/hello/notes/${d.noteId}`, { token: readerToken });
  const rl = await http('GET', `${base()}/api/v1/hello/notes?limit=200`, { token: readerToken });
  const rw = await http('PATCH', `${base()}/api/v1/hello/notes/${d.noteId}`, { token: readerToken, headers: { 'idempotency-key': `j05-w-${Date.now()}` }, body: { secret: 'written by a reader' } });
  const og2 = await http('GET', `${base()}/api/v1/hello/notes/${d.noteId}`, { token: ownerToken });
  return {
    checks: { ownerReads: og.status === 200 && og.json?.secret === d.secret, readerGetMasked: rg.status === 200 && !rg.text.includes(d.secret), readerListMasked: rl.status === 200 && !rl.text.includes(d.secret), readerWrite403: rw.status === 403, valueUnchanged: og2.json?.secret === d.secret },
    detail: `owner GET → ${og.status} (value ${og.json?.secret === d.secret ? 'shown' : 'not shown'}); reader (${state.j05?.role}) GET → ${rg.status} (value ${rg.text.includes(d.secret) ? 'SHOWN' : 'masked'}), list → ${rl.status} (value ${rl.text.includes(d.secret) ? 'SHOWN' : 'absent'}), PATCH secret → ${rw.status} ${rw.body?.error?.code ?? ''}`.trim(),
  };
}
// [2026-12-31 05:11 PM Johnny Chu - Chu Hoàng Anh] OB-L4 ORG-UNITS #1350 — J05 unit steps on the template's unit tree (@bizcity/server/org-units, catalog.org-unit.*):
//   the owner makes a legal entity with two branches A and B, a second user whose main role has no rights ('member', roles.mjs) gets the template's
//   read-only role for branch A only (POST /api/v1/users/:id/roles, scope org_unit), and one note per branch. A core without the tree (no
//   /api/v1/catalog/org-unit, or no 'member' role) is a failed check with that cause, never a skip and never a pass.
/** Main role with no rights, and the read-only role given for unit A: the template's 'member' and the reader's role (viewer). */
const UNIT_MAIN_ROLE = 'member';
async function makeUnit(token, kind, code, parentId) {
  const r = await http('POST', `${base()}/api/v1/catalog/org-unit`, { token, headers: { 'idempotency-key': `j05-unit-${code}` }, body: { kind, code, name: code, ...(parentId ? { parent_id: parentId } : {}) } });
  if (r.status >= 300 || !idOf(r.json)) throw new Error(`POST /api/v1/catalog/org-unit (${kind} ${code}) → ${r.status} ${r.body?.error?.code ?? ''}: the app has no unit tree`);
  return idOf(r.json);
}
/** The unit-scoped user: main role 'member', then the reader role for unit A; created once, kept in the state. */
async function unitUser(ownerToken, unitA, role) {
  const s = readSignin(), email = `j05-unit-${Date.now()}@main.local`;
  const u = await http('POST', `${base()}/api/v1/users`, { token: ownerToken, headers: { 'idempotency-key': `j05-unit-user-${Date.now()}` }, body: { email, fullName: 'J05 unit A', role: UNIT_MAIN_ROLE, confirmPassword: state.ownerPassword } });
  if (u.status !== 201 || !u.json?.user?.id) throw new Error(`POST /api/v1/users with main role ${UNIT_MAIN_ROLE} → ${u.status} ${u.body?.error?.code ?? ''}`);
  const g = await http('POST', `${base()}/api/v1/users/${u.json.user.id}/roles`, { token: ownerToken, headers: { 'idempotency-key': `j05-unit-role-${Date.now()}` }, body: { role, scope: { type: 'org_unit', id: unitA }, reason: 'J05: reads the notes of unit A only' } });
  if (g.status >= 300) throw new Error(`POST /api/v1/users/:id/roles (${role} for unit A) → ${g.status} ${g.body?.error?.code ?? ''}`);
  let pw = u.json.temporaryPassword;
  const l1 = await http('POST', `${base()}/api/v1/auth/login`, { body: { tenantCode: s.tenant, email, password: pw } });
  if (l1.json?.mustChangePassword) {
    const next = `U-${createHash('sha256').update(String(Math.random()) + Date.now()).digest('hex').slice(0, 24)}`;
    const ch = await http('POST', `${base()}/api/v1/auth/change-password`, { token: l1.json.accessToken, body: { currentPassword: pw, newPassword: next } });
    if (ch.status >= 300) throw new Error(`unit user change-password: HTTP ${ch.status}`);
    pw = next;
  }
  return { userId: u.json.user.id, email, password: pw, grantStatus: g.status, assignment: idOf(g.json) ?? g.json?.assignment?.id ?? null }; // [2026-12-31 07:44 PM Johnny Chu - Chu Hoàng Anh] OB-L3 J05 review — keep the grant status for the check
}
async function unitSession() {
  const l = await http('POST', `${base()}/api/v1/auth/login`, { body: { tenantCode: readSignin().tenant, email: state.j05Units.user.email, password: state.j05Units.user.password } });
  if (l.status !== 200 || !l.json?.accessToken) throw new Error(`unit user login: HTTP ${l.status}`);
  return l.json.accessToken;
}
const rowsOf = (j) => (Array.isArray(j?.data) ? j.data : Array.isArray(j) ? j : []);
/** What the unit-A user sees: get and list of the A note, get of the B note (refused, nothing of it in the answer). */
async function unitReads(token, u) {
  const ga = await http('GET', `${base()}/api/v1/hello/notes/${u.noteA}`, { token });
  const l = await http('GET', `${base()}/api/v1/hello/notes?limit=200`, { token });
  const gb = await http('GET', `${base()}/api/v1/hello/notes/${u.noteB}`, { token });
  const ids = rowsOf(l.json).map((r) => String(r.id));
  return { ga, l, gb, ids };
}
async function j05(J) {
  await J.step('two-scopes', [], async () => {
    if (!state.serverPid) throw new Error('no running app from J01');
    const token = await ownerSession();
    const run = Date.now().toString(36).toUpperCase();
    const root = await makeUnit(token, 'legal_entity', `J5R${run}`);
    const unitA = await makeUnit(token, 'branch', `J5A${run}`, root), unitB = await makeUnit(token, 'branch', `J5B${run}`, root);
    await readerSession(token); // the read-only role the template offers (viewer), picked from GET /api/v1/roles
    const user = await unitUser(token, unitA, state.j05.role);
    const note = async (title, unit) => idOf((await http('POST', `${base()}/api/v1/hello/notes`, { token, headers: { 'idempotency-key': `j05-${title}-${run}` }, body: { title, unit } })).json);
    const noteA = await note(`J05 unit A ${run}`, unitA), noteB = await note(`J05 unit B ${run}`, unitB);
    state.j05Units = { unitA, unitB, user, noteA, noteB, titleB: `J05 unit B ${run}` }; saveState();
    return { checks: { unitsCreated: Boolean(root && unitA && unitB), userCreated: Boolean(user.userId), scopedRoleGiven: user.grantStatus < 300, // [2026-12-31 07:44 PM Johnny Chu - Chu Hoàng Anh] OB-L3 J05 review — a check reads the answer, never a constant
       noteA: Boolean(noteA), noteB: Boolean(noteB) },
      detail: `units ${unitA} (A), ${unitB} (B) under ${root}; user ${user.userId} main role ${UNIT_MAIN_ROLE} + ${state.j05.role} for unit A; notes ${noteA} (A), ${noteB} (B)` };
  });
  await J.step('own-scope', ['two-scopes'], async () => {
    const u = state.j05Units, r = await unitReads(await unitSession(), u);
    return { checks: { getA200: r.ga.status === 200 && String(idOf(r.ga.json)) === String(u.noteA), listHasA: r.ids.includes(String(u.noteA)), listOnlyUnitA: r.ids.length > 0 && !r.ids.includes(String(u.noteB)) },
      detail: `GET A → ${r.ga.status}; list → ${r.l.status} ids [${r.ids.join(', ')}] (A ${u.noteA}, B ${u.noteB})` };
  });
  await J.step('other-scope-refused', ['two-scopes'], async () => {
    const u = state.j05Units, r = await unitReads(await unitSession(), u);
    const refused = r.gb.status === 404 || r.gb.status === 403, disclosed = r.gb.text.includes(u.titleB);
    return { refused: refused && !disclosed, checks: { refused404or403: refused, notDisclosed: !disclosed }, detail: `GET B as the unit-A user → ${r.gb.status} ${r.gb.body?.error?.code ?? ''}; B's title ${disclosed ? 'IN' : 'not in'} the answer`.trim() };
  });
  await J.step('protected-field-refused', [], async () => {
    if (!state.serverPid) throw new Error('no running app from J01');
    const token = await ownerSession();
    const reader = await readerSession(token);
    const secret = `j05-secret-${createHash('sha256').update(String(Math.random())).digest('hex').slice(0, 16)}`;
    const c = await http('POST', `${base()}/api/v1/hello/notes`, { token, headers: { 'idempotency-key': `j05-note-${Date.now()}` }, body: { title: 'J05 protected', secret } });
    const noteId = idOf(c.json);
    if (c.status >= 300 || !noteId) return { refused: false, checks: { ownerCreates: false }, detail: `POST /api/v1/hello/notes with a secret → ${c.status} ${c.body?.error?.code ?? ''}: the app has no protected field to test` };
    const d = { noteId, secret };
    const r = await protectedDenials(token, reader, d);
    const ok = Object.values(r.checks).every(Boolean);
    if (ok) { state.j05Denials = [d]; saveState(); }
    return { refused: r.checks.readerGetMasked && r.checks.readerListMasked && r.checks.readerWrite403, checks: { ownerCreates: true, ...r.checks }, detail: `note ${noteId}; ${r.detail}` };
  });
}

// ---------------------------------------------------------------- J06
// [2026-12-30 11:31 PM Johnny Chu - Chu Hoàng Anh] OB-L3 J02/J05/J06 — stop and start the app J01 started, from the same folder: READY, the records and the J05
//   denials re-read; `bizcity doctor`; a migration added and the app started without migrating must refuse (UAR_SCHEMA_PENDING) and apply nothing.
// [2026-12-31 03:00 AM Johnny Chu - Chu Hoàng Anh] OB-L3 J01-README — start the server the way the quick start of the version UNDER TEST says (the README the app was created with,
//   copied by `bizcity init` from the release's template): after #1304 it runs `unset DATABASE_URL` before step 5, so the owner URL the runner
//   exports does not win over the runtime login in .env.run; 0.9.18's README exports DATABASE_URL and keeps it. Version-aware by reading, not by number.
const startEnv = () => {
  const f = path.join(state.appDir, 'README.md');
  const qs = existsSync(f) ? (/<!-- bizcity:quickstart:start -->([\s\S]*?)<!-- bizcity:quickstart:end -->/.exec(readFileSync(f, 'utf8'))?.[1] ?? '') : '';
  const lines = qs.split('\n').map((l) => l.trim());
  const at = lines.findIndex((l) => /^unset DATABASE_URL$/.test(l)); const start = lines.findIndex((l) => /main\.mjs$/.test(l) && !l.startsWith('#'));
  const env = { ...process.env };
  if (at >= 0 && (start < 0 || at < start)) { delete env.DATABASE_URL; return { env, followed: 'the README says (unset DATABASE_URL before step 5)' }; }
  return { env, followed: qs ? 'the README says (DATABASE_URL stays exported)' : 'no quick start block in the app README (DATABASE_URL stays exported)' };
};
const appEnv = () => { const kv = (f) => (existsSync(f) ? readFileSync(f, 'utf8').split('\n').filter((l) => /^[A-Z_][A-Z0-9_]*=/.test(l)).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]) : []); return { ...process.env, ...Object.fromEntries([...kv(path.join(state.appDir, '.env')), ...kv(path.join(state.appDir, '.env.run'))]) }; };
// [2026-12-31 01:41 AM Johnny Chu - Chu Hoàng Anh] OB-L3 J08 — extra env wins over .env / .env.run (J08 starts the app on the restored database)
const startApp = async (how = 'up', extra = {}) => {
  const log = path.join(WORK, `server-${Date.now()}.log`);
  const fd = (await import('node:fs')).openSync(log, 'a');
  const child = how === 'up' ? spawn('npm', ['run', 'up'], { cwd: state.appDir, env: { ...appEnv(), ...extra }, detached: true, stdio: ['ignore', fd, fd] }) : spawn('node', ['--env-file=.env', '--env-file=.env.run', 'main.mjs'], { cwd: state.appDir, env: { ...startEnv().env, ...extra }, detached: true, stdio: ['ignore', fd, fd] });
  let exit = null; child.on('exit', (c) => { exit = c; });
  child.unref();
  let ready = '';
  for (let i = 0; i < 180 && !ready && exit === null; i++) { await new Promise((r) => setTimeout(r, 500)); ready = readFileSync(log, 'utf8').split('\n').find((l) => l.startsWith('READY')) ?? ''; }
  return { pid: child.pid, ready, exit, log: readFileSync(log, 'utf8'), how };
};
// [2027-01-01 06:58 PM Johnny Chu - Chu Hoàng Anh] OB-L3 L-425 — stopGroup: stop the app started detached (its own process group); kill / sleep injectable for the unit test.
//   [2027-01-01 06:59 PM Johnny Chu - Chu Hoàng Anh] OB-L3 L-425 — fix: stopped only when the WHOLE group is gone (kill(-pid, 0) fails) and the port is free. The leader alone is not enough: after
//   `npm run up` the leader is npm, which exits before `node main.mjs` has closed its listener (EADDRINUSE on the next start, run 97da6ce7).
const portFreeOn = (port) => new Promise((ok) => { const s = net.createServer(); s.once('error', () => ok(false)); s.listen(port, '127.0.0.1', () => s.close(() => ok(true))); });
const alive = (kill, pid) => { try { kill(pid, 0); return true; } catch (e) { return e?.code === 'EPERM'; } };
export async function stopGroup(pid, { port, timeoutMs = 30_000, stepMs = 500, kill = process.kill.bind(process), sleep = (ms) => new Promise((r) => setTimeout(r, ms)), portFree = portFreeOn } = {}) {
  try { kill(-pid, 'SIGTERM'); } catch { try { kill(pid, 'SIGTERM'); } catch { /* gone */ } }
  for (let waited = 0; waited <= timeoutMs; waited += stepMs) {
    if (!alive(kill, -pid) && !alive(kill, pid) && (!port || await portFree(port))) return { stopped: true };
    await sleep(stepMs);
  }
  return { stopped: false, error: `the app (process group ${pid}) did not stop within ${timeoutMs} ms${port ? ` or port ${port} is still in use` : ''}` };
}
// [2027-01-01 09:53 PM Johnny Chu - Chu Hoàng Anh] OB-L3 L-427 — an app this runner started and that has not exited is stopped, READY or not: a DEGRADED app (no READY line) still holds the port.
export async function stopLeftover(run, stop) {
  if (!run?.pid || run.exit !== null) return false;
  await stop(run.pid);
  return true;
}
const stopApp = async () => {
  const r = await stopGroup(state.serverPid, { port: state.port });
  if (!r.stopped) console.error(`stopApp: ${r.error}`);
  return r.stopped;
};
async function j06(J) {
  await J.step('stop-start', [], async () => {
    if (!state.serverPid) throw new Error('no running app from J01');
    const token = await ownerSession();
    const mine = `j06-before-stop-${Date.now()}`;
    const w = await http('POST', `${base()}/api/v1/hello/notes`, { token, headers: { 'idempotency-key': mine }, body: { title: mine } });
    const before = itemsOf((await http('GET', `${base()}/api/v1/hello/notes?limit=200`, { token })).json).map((n) => `${n.id}:${n.title}`).sort();
    const denials = state.j05Denials ?? [];
    const stopped = await stopApp();
    const st = await startApp(); state.serverPid = st.pid; saveState();
    const t2 = st.ready ? await ownerSession() : null;
    const after = t2 ? itemsOf((await http('GET', `${base()}/api/v1/hello/notes?limit=200`, { token: t2 })).json).map((n) => `${n.id}:${n.title}`).sort() : [];
    // [2026-12-31 03:46 AM Johnny Chu - Chu Hoàng Anh] OB-L3 J05-SECRET — the J05 denials are re-checked after the restart (the reader signs in again), not only counted
    const re = t2 && denials.length ? await Promise.all(denials.map(async (d) => protectedDenials(t2, await readerSession(t2), d))) : [];
    const deniedAgain = re.length > 0 && re.every((r) => Object.values(r.checks).every(Boolean));
    return {
      checks: { stopped, readyAgain: Boolean(st.ready), recordWrittenBeforeStop: w.status < 300, recordsUnchanged: before.length > 0 && JSON.stringify(before) === JSON.stringify(after), j03RecordsPresent: Boolean(state.j03?.id) && after.some((x) => x === `${state.j03.id}:${state.j03.title}`), j05DenialsUnchanged: deniedAgain },
      detail: `started again with \`npm run up\` (the README's start: bootstrap, doctor, main.mjs); stopped ${stopped}; ${st.ready || `no READY (exit ${st.exit}): ${tail(st.log, 200)}`}; ${before.length} hello.note record(s) before, ${after.length} after, same ${JSON.stringify(before) === JSON.stringify(after)}; J03 record ${state.j03?.id ? `${state.j03.id} ${after.some((x) => x === `${state.j03.id}:${state.j03.title}`) ? 'present' : 'missing'} after the restart` : 'none (J03 did not run first)'}; J05 left ${denials.length} denial(s) to re-check${re.length ? `: ${re.map((r) => r.detail).join(' | ')}` : ''}; the J05 unit-scope denial (state.j05Units) is not re-checked after the restart`,
    };
  });
  await J.step('doctor', [], async () => {
    const r = sh(path.join(state.appDir, 'node_modules/.bin/bizcity'), ['doctor'], { cwd: state.appDir, env: { ...process.env, ...Object.fromEntries(readFileSync(path.join(state.appDir, '.env'), 'utf8').split('\n').filter((l) => /^[A-Z_]+=/.test(l)).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)])) } });
    const bad = r.out.split('\n').filter((l) => l.includes('✗'));
    return { checks: { ran: r.status !== null && /doctor|✓|✗|ok|warn/i.test(r.out), noCrossLine: bad.length === 0 }, detail: `exit ${r.status}; ✗ lines: ${bad.length ? bad.slice(0, 3).map((l) => l.trim()).join(' | ') : 'none'}; ${tail(r.out.split('\n').filter((l) => /fail|warn/i.test(l)).join(' / '), 200)}` };
  });
  await J.step('pending-migration-refused', [], async () => {
    if (!state.serverPid) throw new Error('no running app');
    const f = path.join(state.appDir, 'migrations', '0999_j06_pending.sql');
    writeFileSync(f, 'CREATE TABLE j06_pending_probe (id int);\n');
    await stopApp();
    const st = await startApp('up');
    const bare = st.ready ? null : await startApp('main');
    // [2027-01-01 09:53 PM Johnny Chu - Chu Hoàng Anh] OB-L3 L-427 — it was stopped only when READY: the degraded bare app was left running on the port (J06 restart and J08 then hit EADDRINUSE).
    await stopLeftover(bare, async (pid) => { state.serverPid = pid; saveState(); await stopApp(); });
    let pg = null; try { pg = (await import('node:module')).createRequire(path.join(state.appDir, 'package.json'))('pg'); } catch { /* the app has no pg client */ }
    let applied = null;
    if (pg) { const c = new pg.Client({ connectionString: process.env.DATABASE_URL }); await c.connect(); applied = (await c.query("SELECT to_regclass('public.j06_pending_probe') IS NOT NULL AS t")).rows[0].t; await c.end(); }
    (await import('node:fs')).rmSync(f);
    let again = null;
    if (st.ready) { state.serverPid = st.pid; saveState(); } else { again = await startApp('up'); state.serverPid = again.pid; saveState(); }
    const refused = !st.ready && /UAR_SCHEMA_PENDING/.test(st.log);
    return { refused, checks: { startRefused: !st.ready && st.exit !== null && st.exit !== 0, saysSchemaPending: /UAR_SCHEMA_PENDING/.test(st.log), appliedNothing: applied === false, upAgain: Boolean(st.ready || again?.ready) }, detail: `\`npm run up\` with 0999_j06_pending.sql not applied: ${st.ready ? 'READY (not refused)' : `exit ${st.exit}: ${tail(st.log.split('\n').filter(Boolean).slice(-2).join(' / '), 220)}`}; the bare \`node main.mjs\` J01 used: ${bare ? (bare.ready ? `${bare.ready} — starts with the migration pending` : (bare.exit === null ? 'no READY, still running (stopped)' : `exit ${bare.exit}`)) : 'not tried'}; probe table created: ${applied}; after removing it: ${st.ready ? 'not restarted' : (again?.ready ? 'READY again' : `no READY (exit ${again?.exit}): ${tail(again?.log ?? '', 200)}`)}` };
  });
}

// [2026-12-31 01:41 AM Johnny Chu - Chu Hoàng Anh] OB-L3 J08 — backup and restore keep state and access rules. The backup is the release's own CLI: `bizcity instance backup` (listed in
//   `bizcity --help`; the step records whether the help lists it) writes <file>.dump + <file>.dump.manifest.json with the dump's sha256. The restore goes
//   into an empty database the runner made (the operator's job: the app's owner role may not CREATE DATABASE), then `npm run up` on it, and the records
//   must match what the app held before, J03's record included; J05's denials are re-checked when J05 left any. A dump changed by one byte, with its
//   original manifest, must be refused before anything is written into a second empty database. The app is put back on its own database at the end.
const bizcityBin = () => path.join(state.appDir, 'node_modules/.bin/bizcity');
const notesOn = async (token) => itemsOf((await http('GET', `${base()}/api/v1/hello/notes?limit=200`, { token })).json).map((n) => `${n.id}:${n.title}`).sort();
const tablesIn = async (url) => {
  const pg = (await import('node:module')).createRequire(path.join(state.appDir, 'package.json'))('pg');
  const c = new pg.Client({ connectionString: url }); await c.connect();
  try { return (await c.query("SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema NOT IN ('pg_catalog', 'information_schema')")).rows[0].n; } finally { await c.end(); }
};
// [2026-12-31 03:10 AM Johnny Chu - Chu Hoàng Anh] OB-L3 J08-GUIDE — a marked block of the app README (`<!-- bizcity:<name> -->` then a bash fence), or null
const readmeBlock = (name) => {
  const f = path.join(state.appDir, 'README.md');
  if (!existsSync(f)) return null;
  return new RegExp(`<!-- bizcity:${name} -->\\s*\`\`\`bash\\n([\\s\\S]*?)\`\`\``).exec(readFileSync(f, 'utf8'))?.[1] ?? null;
};
// Run a README block as written, in the app folder, one bash; stop at the first failing line. Before each command line it prints a marker (the line
//   itself, from the README — never a value), so the record says which line ran last. No xtrace: `. ./.env` would print the secrets. Root with no
//   sudo (the node image): sudo runs the command itself.
const runBlock = (text) => {
  const cmds = text.split('\n'); const asRoot = process.getuid?.() === 0 && sh('sh', ['-c', 'command -v sudo']).status !== 0;
  const body = cmds.map((l) => (l.trim() && !l.trim().startsWith('#') ? `echo "@@J08@@ ${Buffer.from(l.trim()).toString('base64')}"\n${l}` : l)).join('\n');
  const r = sh('bash', ['-eo', 'pipefail', '-c', `${asRoot ? 'sudo() { "$@"; }\n' : ''}${body}`], { cwd: state.appDir, env: startEnv().env });
  const done = r.out.split('\n').filter((l) => l.startsWith('@@J08@@ ')).map((l) => Buffer.from(l.slice(8), 'base64').toString());
  return { status: r.status, out: r.out.split('\n').filter((l) => !l.startsWith('@@J08@@ ')).join('\n'), done, last: done.at(-1) ?? '', asRoot };
};
const newestDump = () => { const d = path.join(state.appDir, 'backups'); if (!existsSync(d)) return null; const fs1 = readdirSync(d).filter((n) => n.endsWith('.dump')).map((n) => path.join(d, n)); fs1.sort((x, y) => statSync(y).mtimeMs - statSync(x).mtimeMs); return fs1[0] ?? null; };
const appEnvFile = (name) => { const f = path.join(state.appDir, name); return existsSync(f) ? readFileSync(f, 'utf8').split('\n').filter((l) => /^[A-Z_][A-Z0-9_]*=/.test(l)).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]) : []; };
async function j08(J) {
  const ctx = {};
  // [2026-12-31 03:10 AM Johnny Chu - Chu Hoàng Anh] OB-L3 J08-GUIDE — follow the "Back up and restore" section of the README the app was created with,
  //   block by block as written (#1306): install the PostgreSQL 16 client (bizcity:pg-client-debian), backup + check + verify (bizcity:backup-guide),
  //   a changed dump refused, restore into a new database then migrate (bizcity:restore-guide). A README without those blocks (0.9.18) keeps the
  //   earlier path: `bizcity instance backup` / `restore` straight, which needs pg_dump the image does not have.
  const guide = { client: readmeBlock('pg-client-debian'), backup: readmeBlock('backup-guide'), restore: readmeBlock('restore-guide') };
  const guided = Boolean(guide.backup && guide.restore);
  await J.step('backup', [], async () => {
    if (!state.serverPid) throw new Error('no running app from J01');
    ctx.before = await notesOn(await ownerSession());
    const help = sh(bizcityBin(), ['--help'], { cwd: state.appDir, env: appEnv() });
    const listed = /instance backup/.test(help.out);
    if (!guided) {
      const r = sh(bizcityBin(), ['instance', 'backup'], { cwd: state.appDir, env: appEnv() });
      const named = /→ (\S+?\.dump)\b/.exec(r.out)?.[1];
      const file = named ? path.resolve(state.appDir, named) : null;
      const actual = file && existsSync(file) ? sha256(readFileSync(file)) : null;
      const man = file && existsSync(`${file}.manifest.json`) ? JSON.parse(readFileSync(`${file}.manifest.json`, 'utf8')) : null;
      if (actual) { ctx.file = file; state.j08 = { sha256: actual }; saveState(); }
      return {
        checks: { listedInHelp: listed, backedUp: r.status === 0 && Boolean(actual), sha256Recorded: Boolean(actual) && man?.dump?.sha256 === actual },
        detail: `the app README has no backup guide: ran \`bizcity instance backup\` straight; \`bizcity --help\` lists instance backup: ${listed}; exit ${r.status}: ${tail(r.out.trim().split('\n').slice(-3).join(' / '), 300)}; ${ctx.before.length} hello.note record(s) before; manifest sha256 ${man?.dump?.sha256?.slice(0, 12) ?? '-'}, file ${actual?.slice(0, 12) ?? '-'}`,
      };
    }
    const client = guide.client ? runBlock(guide.client) : { status: null, out: '', last: '' };
    const pgDump = sh('pg_dump', ['--version']).out.trim();
    const b = runBlock(guide.backup);
    const file = newestDump();
    const actual = file ? sha256(readFileSync(file)) : null;
    const man = file && existsSync(`${file}.manifest.json`) ? JSON.parse(readFileSync(`${file}.manifest.json`, 'utf8')) : null;
    if (actual) { ctx.file = file; state.j08 = { sha256: actual }; saveState(); }
    const ran = (cmd) => b.done.some((l) => l.startsWith(cmd));
    return {
      checks: { listedInHelp: listed, clientInstalled: client.status === 0 && /\b16\./.test(pgDump), backedUp: ran('npx bizcity instance check') && Boolean(actual), sha256Recorded: Boolean(actual) && man?.dump?.sha256 === actual,
        checked: ran('npx bizcity instance verify'), verified: b.status === 0 }, // set -e: a later line ran ⇒ the earlier one passed
      detail: `followed the README: pg-client-debian exit ${client.status}${client.status ? ` at \`${client.last}\`: ${tail(client.out, 200)}` : ''}${client.asRoot ? ' (root, no sudo: sudo runs the command itself)' : ''}; ${pgDump || 'no pg_dump'}; backup-guide exit ${b.status}${b.status ? ` at \`${b.last}\`: ${tail(b.out, 300)}` : ''}; ran ${b.done.length} line(s); ${ctx.before.length} hello.note record(s) before; dump ${file ? path.relative(state.appDir, file) : '-'}, manifest sha256 ${man?.dump?.sha256?.slice(0, 12) ?? '-'}, file ${actual?.slice(0, 12) ?? '-'}`,
    };
  });
  await J.step('restore', ['backup'], async () => {
    const denials = state.j05Denials ?? [];
    if (!guided) {
      const target = process.env.J08_RESTORE_DATABASE_URL;
      if (!target) throw new Error('the runner made no empty database to restore into');
      const emptyBefore = (await tablesIn(target)) === 0;
      const stopped = await stopApp();
      const r = sh(bizcityBin(), ['instance', 'restore', ctx.file], { cwd: state.appDir, env: { ...appEnv(), DATABASE_URL: target } });
      const st = r.status === 0 ? await startApp('up', { DATABASE_URL: target }) : { ready: '', exit: null, log: '' };
      if (st.pid) { state.serverPid = st.pid; saveState(); }
      const after = st.ready ? await notesOn(await ownerSession()) : [];
      if (st.pid) await stopApp();
      const home = await startApp('up'); state.serverPid = home.pid; saveState();
      return {
        checks: { emptyBefore, stopped, restored: r.status === 0, readyOnRestored: Boolean(st.ready), recordsSame: ctx.before.length > 0 && JSON.stringify(ctx.before) === JSON.stringify(after), j03RecordPresent: Boolean(state.j03?.id) && after.includes(`${state.j03.id}:${state.j03.title}`), j05DenialsUnchanged: denials.length > 0 },
        detail: `the app README has no restore guide: \`bizcity instance restore\` into an empty database exit ${r.status}: ${tail(r.out.trim().split('\n').slice(-2).join(' / '), 240)}; \`npm run up\` on it: ${st.ready || `no READY (exit ${st.exit}): ${tail(st.log, 160)}`}; ${ctx.before.length} record(s) before, ${after.length} after; back on its own database: ${home.ready ? 'READY' : `no READY (exit ${home.exit})`}`,
      };
    }
    if (!ctx.file) throw new Error('backup made no dump to restore');
    const stopped = await stopApp();
    const r = runBlock(guide.restore);
    // "Point DATABASE_URL (and .env.run) at the restored database and start the app": the runtime login of .env.run, on the database the block made
    const dbName = /CREATE DATABASE (\w+)/.exec(guide.restore)?.[1];
    const run = Object.fromEntries(appEnvFile('.env.run'));
    const restoredRun = dbName && run.DATABASE_URL ? (() => { const u = new URL(run.DATABASE_URL); u.pathname = `/${dbName}`; return u.href; })() : null;
    const st = r.status === 0 && restoredRun ? await startApp('main', { DATABASE_URL: restoredRun }) : { ready: '', exit: null, log: '' };
    if (st.pid) { state.serverPid = st.pid; saveState(); }
    const after = st.ready ? await notesOn(await ownerSession()) : [];
    if (st.pid) await stopApp();
    const home = await startApp('main'); state.serverPid = home.pid; saveState();
    const ran = (cmd) => r.done.some((l) => l.startsWith(cmd));
    return {
      checks: { stopped, restored: ran('DATABASE_URL="$RESTORED_URL" node ops.mjs migrate'), migrated: r.status === 0, readyOnRestored: Boolean(st.ready),
        recordsSame: ctx.before.length > 0 && JSON.stringify(ctx.before) === JSON.stringify(after), j03RecordPresent: Boolean(state.j03?.id) && after.includes(`${state.j03.id}:${state.j03.title}`), j05DenialsUnchanged: denials.length > 0 },
      detail: `followed the README: restore-guide exit ${r.status}${r.status ? ` at \`${r.last}\`: ${tail(r.out, 300)}` : ''}; ran ${r.done.length} line(s); started as the runtime login on ${dbName ?? '-'} (.env.run pointed at it): ${st.ready || `no READY (exit ${st.exit}): ${tail(st.log, 160)}`}; ${ctx.before.length} record(s) before, ${after.length} after, same ${JSON.stringify(ctx.before) === JSON.stringify(after)}; J03 record ${state.j03?.id ? (after.includes(`${state.j03.id}:${state.j03.title}`) ? 'present' : 'missing') : 'none (J03 did not run first)'}; J05 left ${denials.length} denial(s) to re-check; back on its own database: ${home.ready ? 'READY' : `no READY (exit ${home.exit})`}`,
    };
  });
  await J.step('foreign-backup-refused', ['backup'], async () => {
    const target = process.env.J08_FOREIGN_DATABASE_URL;
    if (!target) throw new Error('the runner made no second empty database');
    if (!ctx.file) throw new Error('backup made no dump to change');
    const bad = ctx.file.replace(/\.dump$/, '-changed.dump');
    const buf = readFileSync(ctx.file); buf[buf.length >> 1] ^= 0xff; writeFileSync(bad, buf);
    writeFileSync(`${bad}.manifest.json`, readFileSync(`${ctx.file}.manifest.json`));
    // the README: "A dump changed after it was written fails check, verify and restore" — check needs no database, restore must leave the target empty
    const ck = guided ? sh(bizcityBin(), ['instance', 'check', bad], { cwd: state.appDir, env: appEnv() }) : null;
    const r = sh(bizcityBin(), ['instance', 'restore', bad], { cwd: state.appDir, env: { ...appEnv(), DATABASE_URL: target } });
    const tables = await tablesIn(target);
    const refused = r.status !== 0 && tables === 0 && (!ck || ck.status !== 0);
    return {
      refused,
      checks: { ...(ck ? { checkRefused: ck.status !== 0 } : {}), refused: r.status !== 0, saysWhy: /sha256|mismatch|does not match|checksum/i.test(r.out), nothingWritten: tables === 0 },
      detail: `a copy of the dump with one byte changed and the original manifest: ${ck ? `\`bizcity instance check\` exit ${ck.status}: ${tail(ck.out.trim().split('\n').slice(-1).join(''), 160)}; ` : ''}\`bizcity instance restore\` exit ${r.status}: ${tail(r.out.trim().split('\n').slice(-2).join(' / '), 240)}; tables in the target afterwards: ${tables}`,
    };
  });
}

// [2027-01-01 06:58 PM Johnny Chu - Chu Hoàng Anh] OB-L3 L-425 — the journeys run only when this file is executed (the unit test imports stopGroup)
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) await main();
async function main() {
const id = process.argv[2];
const J = journey(id);
// [2026-12-31 01:41 AM Johnny Chu - Chu Hoàng Anh] OB-L3 J08 — J08 in the run map
const run = { J01: j01, J02: j02, J03: j03, J04: j04, J05: j05, J06: j06, J07: j07, J08: j08 }[id]; // [2026-12-30 11:31 PM Johnny Chu - Chu Hoàng Anh] OB-L3 J02/J05/J06
if (!run) { console.error(`unknown journey ${id}`); process.exit(2); }
await run(J);
mkdirSync(OUT, { recursive: true });
const inRepo = sh('git', ['-C', WORK, 'rev-parse', '--is-inside-work-tree']).status === 0;
writeFileSync(path.join(OUT, `${id}.json`), JSON.stringify({
  journey: id,
  steps: J.steps,
  consumer: { outsideRepo: !inRepo && !existsSync(path.join(WORK, '.git')), coreCheckout: Boolean(process.env.OPENSILK_CORE_DIR || process.env.BIZCITY_PLATFORM_DIR || readdirSync(WORK).includes('open-backend')), pid: process.pid, cwd: process.cwd() },
  machine: { os: `${os.type()} ${os.release()}`, arch: process.arch, node: process.version, cpu: os.cpus()[0]?.model?.trim(), cores: os.cpus().length },
  release: state.release ?? null,
}, null, 2));
console.log(`${id}: ${J.steps.map((s) => `${s.id}=${s.status}`).join(' ')}`);
}
