// [2026-12-31 12:30 AM Johnny Chu - Chu Hoàng Anh] OB-L2 FR05 (J04) — the public guide of the tarball app (README, block after <!-- bizcity:api-key-guide -->) is copy-tested:
//   the template is installed from the freshly packed core outside the repo (same path as AT-01 / FR04), migrated, started in production as the runtime role,
//   the owner changes the temporary password, then the README block runs AS WRITTEN in sh (curl + node), with only BASE / EMAIL / PASSWORD set.
//   Expected: a key with scope hello:write (registered by roles.mjs) is issued, creates and lists a note with x-api-key only, and is refused (403) on the
//   key-management route; the key never appears in the server log. Without registerApiScopes the scope is unknown and the block fails at step 1.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { startOnFreePort } from '../../platform/test/_port-retry.mjs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { csdlTrong, skip } from '../../platform/test/_csdl.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '..', '..', '..');
const TPL = path.join(REPO, 'templates', 'tarball-app');
const VER = JSON.parse(readFileSync(path.join(REPO, 'packages', 'server', 'package.json'), 'utf8')).version;
const win = process.platform === 'win32';
const within = (p, base) => { const r = path.relative(base, p); return r === '' || (!r.startsWith('..') && !path.isAbsolute(r)); };
const kvOf = (txt) => Object.fromEntries(txt.split('\n').filter((l) => l.includes('=') && !l.startsWith('#')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));

/** Split concatenated JSON values (curl -s prints no newline after a body) and the plain lines that follow them. */
function splitOutput(text) {
  const out = []; let i = 0;
  while (i < text.length) {
    if (/\s/.test(text[i])) { i += 1; continue; }
    if (text[i] !== '{') { const j = text.indexOf('\n', i); out.push(text.slice(i, j < 0 ? undefined : j).trim()); i = j < 0 ? text.length : j + 1; continue; }
    let depth = 0, str = false, esc = false, j = i;
    for (; j < text.length; j += 1) { const c = text[j]; if (str) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') str = false; } else if (c === '"') str = true; else if (c === '{') depth += 1; else if (c === '}') { depth -= 1; if (depth === 0) break; } }
    out.push(JSON.parse(text.slice(i, j + 1))); i = j + 1;
  }
  return out;
}

/** The bash block right after the <!-- bizcity:api-key-guide --> marker of the template README. */
export function apiKeyGuideBlock(readme) {
  const m = /<!-- bizcity:api-key-guide -->\s*```bash\n([\s\S]*?)\n```/.exec(readme);
  return m ? m[1] : null;
}

test('the README guide block exists and covers the J04 commands (create key, x-api-key CRUD, out-of-scope 403)', () => {
  const block = apiKeyGuideBlock(readFileSync(path.join(TPL, 'README.md'), 'utf8'));
  assert.ok(block, 'README has the bizcity:api-key-guide block');
  for (const want of [/POST "\$BASE\/api\/v1\/api-keys"/, /"scopes":\["hello:write"\]/, /-X POST "\$BASE\/api\/v1\/hello\/notes" -H "x-api-key: \$KEY"/, /"\$BASE\/api\/v1\/hello\/notes\?limit=20" -H "x-api-key: \$KEY"/, /"\$BASE\/api\/v1\/api-keys" -H "x-api-key: \$KEY"/]) assert.match(block, want);
  assert.doesNotMatch(block, /x-api-key: [A-Za-z0-9_]{12,}/, 'no literal key in the guide');
});

test('FR05 on the artifact: the README API-key block runs as written against the template in production', { skip, timeout: 900_000 }, async () => {
  const tmp = realpathSync(mkdtempSync(path.join(tmpdir(), 'oc-fr05-')));
  assert.ok(!within(tmp, REPO));
  const tgz = path.join(tmp, 'tgz');
  const goc = `file:${tgz.split(path.sep).join('/')}/`;
  const pack = spawnSync(process.execPath, [path.join(REPO, 'tools', 'dong-goi.mjs'), VER, tgz, '--goc', goc], { cwd: REPO, encoding: 'utf8', timeout: 400_000 });
  assert.equal(pack.status, 0, `packing the core failed: ${(pack.stdout + pack.stderr).slice(-1500)}`);
  const app = path.join(tmp, 'app');
  cpSync(TPL, app, { recursive: true, filter: (src) => !src.split(path.sep).includes('node_modules') && !src.split(path.sep).includes('test') });
  const pj = JSON.parse(readFileSync(path.join(app, 'package.json'), 'utf8'));
  for (const k of Object.keys(pj.dependencies).filter((d) => d.startsWith('@bizcity/'))) pj.dependencies[k] = `${goc}${k.replace('@bizcity/', 'bizcity-')}-${VER}.tgz`;
  for (const k of Object.keys(pj.devDependencies ?? {}).filter((d) => d.startsWith('@bizcity/'))) pj.devDependencies[k] = `${goc}${k.replace('@bizcity/', 'bizcity-')}-${VER}.tgz`;
  writeFileSync(path.join(app, 'package.json'), JSON.stringify(pj, null, 2));
  const inst = spawnSync('pnpm', ['install', '--offline', '--ignore-workspace', '--reporter=append-only'], { cwd: app, encoding: 'utf8', timeout: 400_000, shell: win });
  assert.equal(inst.status, 0, `pnpm install --offline failed: ${(inst.stdout + inst.stderr).slice(-1500)}`);

  const url = await csdlTrong('oc_t_fr05_api_key_guide');
  const RT = 'oc_fr05_runtime';
  const env = { ...process.env, DATABASE_URL: url, NODE_ENV: 'production', OTEL_SDK_DISABLED: 'true', JWT_SECRET: 'fr05-'.padEnd(48, 'x') };
  delete env.DB_SET_ROLE;
  delete env.APP_RUNTIME_PASSWORD;
  const op = (args, extra = {}) => spawnSync(process.execPath, ['ops.mjs', ...args], { cwd: app, env: { ...env, ...extra }, encoding: 'utf8', timeout: 300_000 });
  for (const [args, extra] of [[['migrate'], { APP_RUNTIME_ROLE: RT }], [['install'], {}], [['bootstrap'], {}]]) {
    const r = op(args, extra); assert.equal(r.status, 0, `${args[0]}: ${r.stdout}${r.stderr}`);
  }
  const sign = kvOf(readFileSync(path.join(app, '.owner-signin.txt'), 'utf8'));
  assert.equal(sign.tenant, 'main', 'the guide signs in to tenant main');

  const st = await startOnFreePort((p) => spawn(process.execPath, ['main.mjs'], { cwd: app, env: { ...env, DB_SET_ROLE: RT, PORT: String(p) } }), { label: 'fr05 app' });
  const { port, child, done } = st; let out = st.out(); child.stdout.on('data', (b) => { out += b; }); child.stderr.on('data', (b) => { out += b; });
  try {
    assert.match(out, /READY/, out.slice(-1200));
    const BASE = `http://127.0.0.1:${port}`;
    const PASSWORD = 'Fr05-owner-2026!guide';
    const l = await fetch(`${BASE}/api/v1/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ tenantCode: sign.tenant, email: sign.email, password: sign.password }) });
    const lt = await l.json();
    assert.equal(l.status, 200, JSON.stringify(lt));
    const ch = await fetch(`${BASE}/api/v1/auth/change-password`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${lt.data.accessToken}` }, body: JSON.stringify({ currentPassword: sign.password, newPassword: PASSWORD }) });
    assert.equal(ch.status, 200, await ch.text());

    // the block exactly as the README prints it; `set -e` + echo of KEY length so a failed step is visible, never the key itself
    const block = apiKeyGuideBlock(readFileSync(path.join(app, 'README.md'), 'utf8'));
    const script = `set -e\n${block}\necho "KEYLEN=\${#KEY}"\necho "KEY=$KEY" > "$KEYFILE"\n`;
    const keyFile = path.join(tmp, 'key.txt');
    const r = spawnSync('sh', ['-c', script], { encoding: 'utf8', timeout: 120_000, env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, BASE, EMAIL: sign.email, PASSWORD, KEYFILE: keyFile } });
    assert.equal(r.status, 0, `guide block failed: ${r.stdout}\n${r.stderr}`);
    const [created, listed, refused] = splitOutput(r.stdout);
    const key = readFileSync(keyFile, 'utf8').trim().slice(4);
    assert.ok(key.length > 20 && !/undefined|null/.test(key), `a key was issued (length ${key.length})`);
    assert.equal(created?.ok, true, r.stdout);
    assert.equal(created.data.title, 'From a program');
    assert.ok(listed.data.data.some((n) => n.title === 'From a program'), JSON.stringify(listed));
    assert.equal(refused, '403', 'out of scope: the key cannot list keys');
    assert.ok(!out.includes(key), 'the key never appears in the server log');
  } finally {
    child.kill('SIGTERM');
    await done;
  }
});
