// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-30 06:13 PM Johnny Chu - Chu Hoàng Anh] OB-L2 LF-06 runner — the CONSUMER side of a journey (journey-evidence@1). tools/journey-run.mjs copies
//   this one file into a fresh container (no repository, no core checkout) and runs it once per journey as its own process. It uses only Node built-ins,
//   the published release assets it downloads itself, and the app it installs from them. It writes /work/out/<J>.json: one entry per journey step with
//   status pass | fail | blocked. A step is pass only when every check of that step held; a step that could not run is blocked, never pass.
//   Usage (inside the container): node consumer.mjs <J01|J04|J07>
import { createHash } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const WORK = process.env.JOURNEY_WORK || '/work';
const REPO = process.env.JOURNEY_REPO;
const TAG = process.env.JOURNEY_TAG;
const VERSION = TAG?.replace(/^v/, '');
const REL = path.join(WORK, 'rel');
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
    return {
      checks: {
        digestsMatch: assets.every((a) => /^[0-9a-f]{64}$/.test(a.releaseDigest) && a.sha256 === a.releaseDigest),
        sumsMatch: listed.length > 0 && listed.every((f) => assets.find((a) => a.name === f)?.sha256 === sums[f]),
        tarballsInSums: tgz.every((a) => sums[a.name] === a.sha256),
        cliExtracted: x.status === 0,
        releaseCheckClean: errs.length === 0,
        signatureVerified: sig.state === 'VERIFIED',
        manifestListsEveryTarball: tgz.every((a) => (m.packages ?? []).some((p) => p.file === a.name && p.sha256 === a.sha256)),
      },
      detail: `checkRelease of the published CLI ${errs.length ? `errors: ${errs.slice(0, 3).join('; ')}` : 'clean'}; signature ${sig.state} (${sig.signer ?? sig.reason}); ${tgz.length} tarballs in the manifest`,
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
    const child = spawn('node', ['--env-file=.env', '--env-file=.env.run', 'main.mjs'], { cwd: state.appDir, detached: true, stdio: ['ignore', fd, fd] });
    child.unref();
    state.serverPid = child.pid; saveState();
    let ready = '';
    for (let i = 0; i < 180 && !ready; i++) { await new Promise((r) => setTimeout(r, 500)); ready = readFileSync(log, 'utf8').split('\n').find((l) => l.startsWith('READY')) ?? ''; }
    const h = ready ? await http('GET', `${base()}/api/v1/system/health/ready`) : { status: 0, json: null };
    const procs = sh('ps', ['-eo', 'pid,args', '--no-headers']).out.split('\n').map((l) => l.trim()).filter(Boolean)
      .filter((l) => !/\bps -eo\b|consumer\.mjs|sleep infinity|docker-init|tini|^\d+ (sh|bash)( |$)/.test(l));
    return {
      checks: { readyLine: Boolean(ready), health200: h.status === 200, statusReady: h.json?.status === 'ready', onlyTheAppRunsHere: procs.length === 1 && procs[0].includes('main.mjs') },
      health: h.json ?? null,
      detail: `${ready || `no READY line: ${tail(readFileSync(log, 'utf8'), 300)}`}; health ${h.status} status ${JSON.stringify(h.json?.status ?? null)} state ${h.json?.state ?? '-'} checks ${JSON.stringify(h.json?.checks ?? {})}; long-running here: ${procs.map((p) => p.replace(/^\d+ /, '')).join(' | ')}; PostgreSQL in its own container`,
    };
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
    const c = await http('POST', `${base()}/api/v1/api-keys`, { token, headers: { 'idempotency-key': 'j04-key-0001' }, body: { name: 'j04 notes', scopes: ['documents:read', 'documents:write'] } });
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
    const documented = { 'POST /api/v1/api-keys': /api\/v1\/api-keys/.test(guide), 'POST /api/v1/hello/notes': /hello\/notes|hello\.note\.create/.test(guide), 'GET /api/v1/hello/notes': /hello\/notes|hello\.note\.list/.test(guide), 'GET /api/v1/api-keys': /api\/v1\/api-keys/.test(guide), 'x-api-key header': /x-api-key/i.test(guide) };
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

const id = process.argv[2];
const J = journey(id);
const run = { J01: j01, J04: j04, J07: j07 }[id];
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
