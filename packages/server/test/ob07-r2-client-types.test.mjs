// [2026-12-31 03:20 AM Johnny Chu - Chu Hoàng Anh] OB07-R2 typed action client (OB-L2) — `bizcity client types` turns the app's OpenAPI into a types-only
//   `Actions` map, and `createClient<Actions>()` of @bizcity/web-shell/api-client checks ids, inputs and outputs at compile time.
//   1. converter: JSON Schema ⇒ TS cases; the file has no URL, token or key even when the document carries them in text;
//   2. tsc (no database): a consumer outside the repo compiles with correct calls and FAILS on a wrong id, a wrong field, a missing required field
//      and a wrong output use (red before the typed overload existed: createClient took no type argument);
//   3. artifact: the template installed from the freshly packed core, started in production; the app's own CLI writes the types from the live
//      document (owner token sent, never written), and the consumer type-checks against the real hello actions.
//   tsc = the repo's TypeScript (devDependency); the consumer sees the built @bizcity/web-shell (dist/*.d.ts, as a published app does); no new dependency. Test 3 needs TEST_DATABASE_URL, else SKIP (not a PASS).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { startOnFreePort } from '../../platform/test/_port-retry.mjs';
import { csdlTrong, skip } from '../../platform/test/_csdl.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '..', '..', '..');
const TPL = path.join(REPO, 'templates', 'tarball-app');
const VER = JSON.parse(readFileSync(path.join(REPO, 'packages', 'server', 'package.json'), 'utf8')).version;
const win = process.platform === 'win32';
const TSC = path.join(path.dirname(createRequire(path.join(REPO, 'packages', 'web-shell', 'package.json')).resolve('typescript/package.json')), 'bin', 'tsc');
const API_CLIENT = path.join(REPO, 'packages', 'web-shell', 'dist', 'api-client.js').split(path.sep).join('/');
const { actionTypesFromOpenApi, schemaToTs } = await import(pathToFileURL(path.join(REPO, 'packages', 'cli', 'src', 'client-types.mjs')).href);
/** The bash block right after `<!-- bizcity:client-types -->` in the template README. */
export function clientTypesBlock(readme, tag = 'client-types') { const m = new RegExp(`<!-- bizcity:${tag} -->\\s*\`\`\`bash\\n([\\s\\S]*?)\\n\`\`\``).exec(readme); return m ? m[1] : null; }
// [2027-01-02 10:04 PM Johnny Chu - Chu Hoàng Anh] OB-L3 L-436 — the app installed with `pnpm install` runs the README's pnpm block (`pnpm exec bizcity`): on Windows, npx of npm 11.21.3 does not find a pnpm-installed CLI
export const clientTypesPnpmBlock = (readme) => clientTypesBlock(readme, 'client-types-pnpm');
const kvOf = (txt) => Object.fromEntries(txt.split('\n').filter((l) => l.includes('=') && !l.startsWith('#')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));

/** Type-check one consumer file next to the generated `actions.ts`, outside the repo; returns tsc's status and output. */
function tsc(dir, consumer) {
  writeFileSync(path.join(dir, 'consumer.ts'), consumer);
  writeFileSync(path.join(dir, 'tsconfig.json'), JSON.stringify({ compilerOptions: { strict: true, noEmit: true, target: 'ES2022', module: 'NodeNext', moduleResolution: 'NodeNext', lib: ['ES2022', 'DOM', 'DOM.Iterable'], types: [], skipLibCheck: true, allowImportingTsExtensions: false }, files: ['consumer.ts'] }));
  const r = spawnSync(process.execPath, [TSC, '-p', dir], { encoding: 'utf8', timeout: 120_000 });
  return { status: r.status, out: `${r.stdout}${r.stderr}` };
}

const DOC = {
  openapi: '3.1.0', info: { title: 'Shop', version: '1.2.3' }, servers: [{ url: 'https://secret.example.com' }],
  paths: {
    '/api/v1/notes': {
      post: {
        operationId: 'shop.note.create', summary: 'Create a note — see https://docs.example.com/x?token=abc */ hack',
        parameters: [{ name: 'Idempotency-Key', in: 'header', required: true, schema: { type: 'string' } }, { name: 'dryRun', in: 'query', schema: { type: 'string' } }],
        requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['title'], properties: { title: { type: 'string', description: 'Title, e.g. sk_live_123 at http://x.y' }, tags: { type: 'array', items: { type: 'string' } }, size: { enum: ['S', 'M'] } }, additionalProperties: false } } } },
        responses: { 201: { content: { 'application/json': { schema: { type: 'object', properties: { ok: { const: true }, data: { type: 'object', required: ['id', 'title'], properties: { id: { type: 'string' }, title: { type: 'string' }, done: { type: ['boolean', 'null'] } } } } } } } } },
        'x-bizcity-action': { id: 'shop.note.create', permission: 'notes:write', effect: 'write' },
      },
      get: {
        operationId: 'shop.note.list', parameters: [{ name: 'limit', in: 'query', schema: { type: 'integer' } }, { name: 'q', in: 'query', schema: { type: 'string' } }],
        responses: { 200: { content: { 'application/json': { schema: { type: 'object', properties: { data: { type: 'object', properties: { data: { type: 'array', items: { type: 'object', required: ['id'], properties: { id: { type: 'string' }, title: { type: 'string' } } } }, meta: { type: 'object', additionalProperties: true } } } } } } } } },
        'x-bizcity-action': { id: 'shop.note.list', permission: 'notes:read', effect: 'read' },
      },
    },
    '/api/v1/notes/{id}': {
      get: {
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { 200: { content: { 'application/json': { schema: { type: 'object', properties: { data: { anyOf: [{ type: 'object', properties: { id: { type: 'string' } } }, { type: 'null' }] } } } } } } },
        'x-bizcity-action': { id: 'shop.note.get', permission: 'notes:read', effect: 'read' },
      },
    },
    '/api/v1/raw': { get: { responses: { 200: {} } } }, // not an action: left out
  },
};

test('README: the client-types block exists, runs `bizcity client types --url … --out actions.ts` and unsets the token', () => {
  const b = clientTypesBlock(readFileSync(path.join(TPL, 'README.md'), 'utf8'));
  assert.ok(b, 'README has the bizcity:client-types block');
  assert.match(b, /^npx bizcity client types --url http:\/\/127\.0\.0\.1:4100 --out actions\.ts$/m);
  assert.match(b, /^unset BIZCITY_TOKEN$/m);
  assert.doesNotMatch(b, /eyJ[A-Za-z0-9_-]{10,}/, 'no literal token');
  // [2027-01-02 10:04 PM Johnny Chu - Chu Hoàng Anh] OB-L3 L-436 — the same block for an app installed with pnpm install: the README's pnpm command
  const pb = clientTypesPnpmBlock(readFileSync(path.join(TPL, 'README.md'), 'utf8'));
  assert.ok(pb, 'README has the bizcity:client-types-pnpm block');
  assert.match(pb, /^pnpm exec bizcity client types --url http:\/\/127\.0\.0\.1:4100 --out actions\.ts$/m);
  assert.doesNotMatch(pb, /\bnpx\b/, 'the pnpm block does not use npx');
  assert.match(pb, /^unset BIZCITY_TOKEN$/m);
});

test('schemaToTs: types, unions, enums, arrays, objects, unknown fallbacks', () => {
  assert.equal(schemaToTs({ type: 'string' }), 'string');
  assert.equal(schemaToTs({ type: 'integer' }), 'number');
  assert.equal(schemaToTs({ type: ['string', 'null'] }), 'string | null');
  assert.equal(schemaToTs({ enum: ['a', 'b'] }), '"a" | "b"');
  assert.equal(schemaToTs({ const: 3 }), '3');
  assert.equal(schemaToTs({ type: 'array', items: { type: 'number' } }), 'number[]');
  assert.equal(schemaToTs({ type: 'array', items: { anyOf: [{ type: 'string' }, { type: 'number' }] } }), 'Array<string | number>');
  assert.equal(schemaToTs({ type: 'object', properties: { 'a-b': { type: 'string' }, c: { type: 'boolean' } }, required: ['c'] }), '{\n  "a-b"?: string;\n  c: boolean;\n}');
  assert.equal(schemaToTs({ type: 'object', additionalProperties: true }), '{\n  [key: string]: unknown;\n}');
  assert.equal(schemaToTs({ type: 'object' }), 'Record<string, unknown>');
  for (const s of [{}, true, undefined, { $ref: '#/components/schemas/X' }, { not: {} }, { enum: [{ a: 1 }] }, { anyOf: [{ type: 'string' }, {}] }]) assert.equal(schemaToTs(s), 'unknown', JSON.stringify(s));
});

test('actionTypesFromOpenApi: one entry per action id; input = path + query + body (not headers, not dryRun); types only, no URL or key', () => {
  const { text, actions } = actionTypesFromOpenApi(DOC, { cliVersion: '9.9.9' });
  assert.deepEqual(actions, ['shop.note.create', 'shop.note.get', 'shop.note.list']);
  assert.match(text, /"shop\.note\.create": \{\n    input: \{\n      \/\*\* Title, e\.g\. sk_live_123 at <url> \*\/\n      title: string;\n      tags\?: string\[\];\n      size\?: "S" \| "M";\n    \};/);
  assert.match(text, /"shop\.note\.get": \{\n    input: \{\n      id: string;\n    \};\n    output: \{\n      id\?: string;\n    \} \| null;/);
  assert.doesNotMatch(text, /Idempotency-Key|dryRun/);
  assert.doesNotMatch(text, /https?:\/\/|secret\.example|token=abc/, 'no URL from the document reaches the file');
  assert.doesNotMatch(text, /\*\/ hack/, 'a summary cannot close the comment');
  assert.match(text, /^export type Actions = \{/m);
  assert.throws(() => actionTypesFromOpenApi({ paths: {} }), (e) => e.code === 'CLI_OPENAPI_INVALID');
});

/** Correct use compiles; each wrong use fails with the expected error. Shared by the static and the artifact test. */
function consumerCases(dir, { create, list, get, required, extra, outField = required, rowField = 'id' }) {
  const head = `import { createClient } from '${API_CLIENT}';\nimport type { Actions } from './actions.js';\nconst api = createClient<Actions>({ base: 'http://127.0.0.1:1' });\n`;
  const ok = tsc(dir, `${head}export async function run(): Promise<void> {\n  const n = await api.call('${create}', { ${required}: 'x' }, { idempotencyKey: 'k-00000001' });\n  const t: string = n.${outField};\n  const page = await api.list('${list}', { limit: 5 });\n  for (const r of page.items) { ${rowField ? `const id: string = r.${rowField}; void id;` : 'void r;'} }\n  const one = await api.call('${get}', { id: 'a' });\n  void one; void t;\n}\n`);
  assert.equal(ok.status, 0, `correct calls must compile:\n${ok.out}`);
  const bad = {
    'unknown id': [`await api.call('nope.action', {});`, /nope\.action/],
    'unknown field': [`await api.call('${create}', { ${required}: 'x', ${extra}: 1 });`, new RegExp(extra)],
    'missing required field': [`await api.call('${create}', {});`, new RegExp(required)],
    'wrong field type': [`await api.call('${create}', { ${required}: 1 });`, /number/],
    'wrong output use': [`const n = await api.call('${create}', { ${required}: 'x' }); const z: number = n.${outField}; void z;`, /string/],
  };
  for (const [name, [body, want]] of Object.entries(bad)) {
    const r = tsc(dir, `${head}export async function run(): Promise<void> {\n  ${body}\n}\n`);
    assert.notEqual(r.status, 0, `${name} must not compile`);
    assert.match(r.out, want, `${name}: ${r.out.slice(0, 600)}`);
  }
}

test('tsc outside the repo: createClient<Actions>() accepts correct calls and rejects a wrong id, field, type or output use', { timeout: 300_000 }, () => {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'oc-ob07r2-')));
  try {
    writeFileSync(path.join(dir, 'actions.ts'), actionTypesFromOpenApi(DOC).text);
    writeFileSync(path.join(dir, 'package.json'), '{"type":"module"}');
    consumerCases(dir, { create: 'shop.note.create', list: 'shop.note.list', get: 'shop.note.get', required: 'title', extra: 'colour' });
    // the untyped client is unchanged: any id, any input
    const r = tsc(dir, `import { createClient } from '${API_CLIENT}';\nexport async function run(): Promise<void> { const api = createClient({}); const x = await api.call<{ a: number }>('any.id', { b: 1 }); const n: number = x.a; void n; }\n`);
    assert.equal(r.status, 0, r.out);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('artifact: the app\'s CLI writes the types from the live document; the consumer type-checks against the real hello actions', { skip, timeout: 900_000 }, async () => {
  const tmp = realpathSync(mkdtempSync(path.join(tmpdir(), 'oc-ob07r2-app-')));
  const tgz = path.join(tmp, 'tgz');
  const goc = `file:${tgz.split(path.sep).join('/')}/`;
  const pack = spawnSync(process.execPath, [path.join(REPO, 'tools', 'dong-goi.mjs'), VER, tgz, '--goc', goc], { cwd: REPO, encoding: 'utf8', timeout: 400_000 });
  assert.equal(pack.status, 0, `packing the core failed: ${(pack.stdout + pack.stderr).slice(-1500)}`);
  const app = path.join(tmp, 'app');
  cpSync(TPL, app, { recursive: true, filter: (src) => !src.split(path.sep).includes('node_modules') && !src.split(path.sep).includes('test') });
  const pj = JSON.parse(readFileSync(path.join(app, 'package.json'), 'utf8'));
  for (const sec of ['dependencies', 'devDependencies']) for (const k of Object.keys(pj[sec] ?? {}).filter((d) => d.startsWith('@bizcity/'))) pj[sec][k] = `${goc}${k.replace('@bizcity/', 'bizcity-')}-${VER}.tgz`;
  writeFileSync(path.join(app, 'package.json'), JSON.stringify(pj, null, 2));
  // [2027-01-02 10:04 PM Johnny Chu - Chu Hoàng Anh] OB-L3 L-436 — installed as the README says (its pnpm-workspace.yaml applies: no --ignore-workspace); --offline only because the core comes from local tarballs
  const inst = spawnSync('pnpm', ['install', '--offline', '--reporter=append-only'], { cwd: app, encoding: 'utf8', timeout: 400_000, shell: win });
  assert.equal(inst.status, 0, `pnpm install --offline failed: ${(inst.stdout + inst.stderr).slice(-1500)}`);

  const url = await csdlTrong('oc_t_ob07r2_client_types');
  const RT = 'oc_ob07r2_runtime';
  const env = { ...process.env, DATABASE_URL: url, NODE_ENV: 'production', OTEL_SDK_DISABLED: 'true', JWT_SECRET: 'ob07r2-'.padEnd(48, 'x') };
  delete env.DB_SET_ROLE; delete env.APP_RUNTIME_PASSWORD; delete env.BIZCITY_TOKEN; delete env.BIZCITY_API_KEY; delete env.BIZCITY_SERVER;
  const op = (args, extra = {}) => spawnSync(process.execPath, ['ops.mjs', ...args], { cwd: app, env: { ...env, ...extra }, encoding: 'utf8', timeout: 300_000 });
  for (const [args, extra] of [[['migrate'], { APP_RUNTIME_ROLE: RT }], [['install'], {}], [['bootstrap'], {}]]) { const r = op(args, extra); assert.equal(r.status, 0, `${args[0]}: ${r.stdout}${r.stderr}`); }
  const sign = kvOf(readFileSync(path.join(app, '.owner-signin.txt'), 'utf8'));

  const st = await startOnFreePort((p) => spawn(process.execPath, ['main.mjs'], { cwd: app, env: { ...env, DB_SET_ROLE: RT, PORT: String(p) } }), { label: 'ob07r2 app' });
  const { port, child, done } = st; let out = st.out(); child.stdout.on('data', (b) => { out += b; }); child.stderr.on('data', (b) => { out += b; });
  try {
    const BASE = `http://127.0.0.1:${port}`;
    const post = async (p, body, token) => { const r = await fetch(`${BASE}${p}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) }); return { status: r.status, json: await r.json() }; };
    const l = await post('/api/v1/auth/login', { tenantCode: sign.tenant, email: sign.email, password: sign.password });
    const NEWPW = 'Ob07r2-owner-2026!types';
    assert.equal((await post('/api/v1/auth/change-password', { currentPassword: sign.password, newPassword: NEWPW }, l.json.data.accessToken)).status, 200);
    const l2 = await post('/api/v1/auth/login', { tenantCode: sign.tenant, email: sign.email, password: NEWPW });
    const token = l2.json.data.accessToken;

    // the README block as written; only the token placeholder and the port are filled in (the token goes through the environment, never the file)
    // [2027-01-02 10:04 PM Johnny Chu - Chu Hoàng Anh] OB-L3 L-436 — the app was installed with pnpm: run the README's pnpm block as written
    const block = clientTypesPnpmBlock(readFileSync(path.join(app, 'README.md'), 'utf8')).replace('<accessToken>', '"$TOKEN"').replaceAll('http://127.0.0.1:4100', BASE);
    const gen = spawnSync('sh', ['-c', `set -e\n${block}`], { cwd: app, encoding: 'utf8', timeout: 120_000, env: { ...env, TOKEN: token } });
    assert.equal(gen.status, 0, `${gen.stdout}${gen.stderr}`);
    assert.match(gen.stdout, /wrote actions\.ts: \d+ action\(s\)/);
    const text = readFileSync(path.join(app, 'actions.ts'), 'utf8');
    assert.match(text, /"hello\.note\.create": \{/, text.slice(0, 1500));
    assert.ok(!text.includes(token) && !text.includes(BASE) && !/https?:\/\//.test(text), 'types only: no token, no URL');

    const dir = path.join(tmp, 'consumer'); mkdirSync(dir);
    cpSync(path.join(app, 'actions.ts'), path.join(dir, 'actions.ts'));
    writeFileSync(path.join(dir, 'package.json'), '{"type":"module"}');
    assert.match(text, /"hello\.note\.create": \{\n    input: \{\n      title: string;/, 'create input is typed from the app');
    // OB07-R2 gap closed: the entity's columns and the list row are published with their JSON type (title, body: string; row = id + listed columns)
    const entry = (id) => text.slice(text.indexOf(`"${id}": {`), text.indexOf('\n  };', text.indexOf(`"${id}": {`)));
    for (const id of ['hello.note.create', 'hello.note.get']) {
      assert.match(entry(id), /output: \{[^]*\btitle: string;[^]*\bbody: string;/, `${id}: title and body are string\n${entry(id)}`);
    }
    assert.match(entry('hello.note.list'), /data: Array<\{[^]*\bid: string;[^]*\btitle: string;/, `list row: id and title are string\n${entry('hello.note.list')}`);
    consumerCases(dir, { create: 'hello.note.create', list: 'hello.note.list', get: 'hello.note.get', required: 'title', extra: 'colour', outField: 'title', rowField: 'title' });
  } finally {
    child.kill('SIGTERM');
    await done;
    rmSync(tmp, { recursive: true, force: true });
  }
});
