// [2026-12-31 01:47 AM Johnny Chu - Chu Hoàng Anh] OB-L2 BACKUP-GUIDE (OB-L3 J08 found `instance backup` ENOENT on node:24 bookworm) — the "Back up and restore"
//   section of the tarball-app README is copy-tested:
//   1. static: the four marked blocks exist, the client version installed is the compose server's major, every CLI command used exists;
//   2. local install, in a clean node:24 bookworm container (no PostgreSQL tools): the pg-client block (every `sudo ` dropped: root, no sudo in the
//      image), `npm install` of the template from the freshly packed core, `npm run setup`, then the backup and restore blocks as written
//      (only the restored database name is made unique, the shared test server is used by other runs). Plus the README's claim that a changed
//      dump is refused: one byte flipped in a copy ⇒ `instance check` fails;
//   3. compose: the raw-dump stopgap block as written against the template stack, restored copy has the same tables and row count.
// [2026-12-31 07:15 PM Johnny Chu - Chu Hoàng Anh] OB-L2 COMPOSE-BACKUP (backup option B) — 3. is now the compose `backup` service: the compose-backup-guide and
//   compose-restore-guide blocks as written (backup, check, scratch verify, restore into a new database, migrate), same tables and users; the raw dump is gone.
//   Needs Docker and TEST_DATABASE_URL; without them SKIP (not a PASS). The local-install case needs the network (apt, npm registry).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';
import { createServer as netServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { csdlTrong, skip as noDb } from '../../platform/test/_csdl.mjs';
import { keepCoreTarballs } from './fixtures/core-tarballs.mjs';
import { STACKS, sweepStale, teardownOnce } from './fixtures/compose-stack.mjs';
import { runGuideContainer } from './fixtures/guide-container.mjs';

const pg = createRequire(new URL('../../platform/package.json', import.meta.url))('pg');
const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '..', '..', '..');
const TPL = path.join(REPO, 'templates', 'tarball-app');
const VER = JSON.parse(readFileSync(path.join(REPO, 'packages', 'server', 'package.json'), 'utf8')).version;
const IMAGE = 'node:24.15.0-bookworm';
const within = (p, base) => { const r = path.relative(base, p); return r === '' || (!r.startsWith('..') && !path.isAbsolute(r)); };
const docker = spawnSync('docker', ['info', '--format', '{{.ServerVersion}}'], { encoding: 'utf8', timeout: 30_000 });
const noDocker = docker.status !== 0 ? 'Docker is not running' : false;

/** The bash block right after `<!-- bizcity:<name> -->` in the template README. */
export function guideBlock(readme, name) {
  const m = new RegExp(`<!-- bizcity:${name} -->\\s*\`\`\`bash\\n([\\s\\S]*?)\\n\`\`\``).exec(readme);
  return m ? m[1] : null;
}
const README = () => readFileSync(path.join(TPL, 'README.md'), 'utf8');

test('README "Back up and restore": blocks present, client major = compose server major, every CLI command exists', () => {
  const r = README();
  for (const b of ['pg-client-debian', 'backup-guide', 'restore-guide', 'compose-backup-guide', 'compose-restore-guide']) assert.ok(guideBlock(r, b), `block ${b}`);
  const major = /image: postgres:(\d+)/.exec(readFileSync(path.join(TPL, 'compose.yaml'), 'utf8'))[1];
  assert.match(guideBlock(r, 'pg-client-debian'), new RegExp(`postgresql-client-${major}\\b`));
  const cli = readFileSync(path.join(REPO, 'packages', 'cli', 'src', 'cli.mjs'), 'utf8');
  const used = [...(guideBlock(r, 'backup-guide') + guideBlock(r, 'restore-guide')).matchAll(/npx bizcity (instance \w+)/g)].map((m) => m[1]);
  assert.deepEqual([...new Set(used)].sort(), ['instance backup', 'instance check', 'instance restore', 'instance verify']);
  for (const c of used) assert.ok(cli.includes(`'${c}'`), `CLI has ${c}`);
  // [2026-12-31 07:15 PM Johnny Chu - Chu Hoàng Anh] OB-L2 COMPOSE-BACKUP (backup option B) — the compose stack backs up with the same CLI (no raw-dump stopgap left); its client tools are the compose server's major
  assert.doesNotMatch(r, /bizcity:compose-dump-guide|Known gap:\*\* this is a raw dump/);
  assert.match(readFileSync(path.join(TPL, 'Dockerfile'), 'utf8'), new RegExp(`AS backup[\\s\\S]*ARG PG_MAJOR=${major}\\b`));
  const composeUsed = [...guideBlock(r, 'compose-backup-guide').matchAll(/run --rm backup (instance \w+)/g)].map((m) => m[1]);
  assert.deepEqual([...new Set(composeUsed)].sort(), ['instance backup', 'instance check', 'instance verify']);
  // [2026-12-31 02:49 AM Johnny Chu - Chu Hoàng Anh] OB-L2 BACKUP-GUIDE — the blocks export .env (owner URL); they must unset it, or it wins over .env.run at start (L-313, #1304)
  for (const b of ['backup-guide', 'restore-guide']) assert.match(guideBlock(r, b), /\nunset DATABASE_URL\b[^\n]*$/, `${b} ends with unset DATABASE_URL`);
});

function packApp(prefix) {
  const tmp = realpathSync(mkdtempSync(path.join(tmpdir(), prefix)));
  assert.ok(!within(tmp, REPO));
  const app = path.join(tmp, 'app');
  cpSync(TPL, app, { recursive: true, filter: (src) => !within(src, path.join(TPL, 'test')) && !src.split(path.sep).includes('node_modules') && !src.split(path.sep).includes('data') });
  const vendor = path.join(app, 'vendor');
  const pack = spawnSync(process.execPath, [path.join(REPO, 'tools', 'dong-goi.mjs'), VER, vendor, '--goc', 'file:/app/vendor/'], { cwd: REPO, encoding: 'utf8', timeout: 400_000 });
  assert.equal(pack.status, 0, `packing the core failed: ${(pack.stdout + pack.stderr).slice(-1500)}`);
  return { tmp, app, vendor };
}
const fileDeps = (app, keepCli) => {
  const pj = JSON.parse(readFileSync(path.join(app, 'package.json'), 'utf8'));
  for (const k of Object.keys(pj.dependencies).filter((d) => d.startsWith('@bizcity/'))) pj.dependencies[k] = `file:./vendor/${k.replace('@bizcity/', 'bizcity-')}-${VER}.tgz`;
  if (keepCli) for (const k of Object.keys(pj.devDependencies ?? {}).filter((d) => d.startsWith('@bizcity/'))) pj.devDependencies[k] = `file:./vendor/${k.replace('@bizcity/', 'bizcity-')}-${VER}.tgz`;
  else delete pj.devDependencies;
  writeFileSync(path.join(app, 'package.json'), JSON.stringify(pj, null, 2));
};

test('local install in a clean node:24 bookworm: install the client tools, then back up, check, verify and restore as the README says', { skip: noDocker || noDb, timeout: 1_800_000 }, async () => {
  const { tmp, app } = packApp('oc-bkg-');
  fileDeps(app, true);
  const url = new URL(await csdlTrong('oc_t_backup_guide'));
  const restoredName = `myapp_restored_${randomBytes(3).toString('hex')}`;
  const runtimeRole = `oc_bkg_${randomBytes(3).toString('hex')}`;
  const inContainer = (u) => { const x = new URL(u); if (['127.0.0.1', 'localhost'].includes(x.hostname)) x.hostname = 'host.docker.internal'; return x.href; };
  writeFileSync(path.join(app, '.env'), [`DATABASE_URL=${inContainer(url.href)}`, `APP_RUNTIME_ROLE=${runtimeRole}`, `JWT_SECRET=${randomBytes(32).toString('hex')}`, `BACKUP_ADMIN_URL=${inContainer(url.href)}`, ''].join('\n'));
  const readme = readFileSync(path.join(app, 'README.md'), 'utf8');
  const install = guideBlock(readme, 'pg-client-debian').replace(/\bsudo /g, '');
  const restore = guideBlock(readme, 'restore-guide').replaceAll('myapp_restored', restoredName);
  const script = [
    'set -e', 'cd /app',
    'echo "=== tools before"; (command -v pg_dump || echo "no pg_dump")',
    install,
    'echo "=== npm install"; npm install --no-audit --no-fund --loglevel=error',
    'echo "=== setup"; npm run setup',
    'echo "=== backup"', guideBlock(readme, 'backup-guide'),
    'echo "=== tamper"; F=$(ls -t backups/*.dump | head -1); cp "$F" /tmp/changed.dump; cp "$F.manifest.json" /tmp/changed.dump.manifest.json',
    'printf "\\xff" | dd of=/tmp/changed.dump bs=1 seek=4096 count=1 conv=notrunc 2>/dev/null',
    'if npx bizcity instance check /tmp/changed.dump; then echo "TAMPER-ACCEPTED"; else echo "TAMPER-REFUSED"; fi',
    'echo "=== restore"', restore,
    'echo "=== done"',
  ].join('\n');
  writeFileSync(path.join(app, 'guide.sh'), script);
  const admin = new pg.Client({ connectionString: url.href }); await admin.connect();
  try {
    // [2027-01-01 01:08 AM Johnny Chu - Chu Hoàng Anh] OB-L2 L-392 — the app is COPIED into the container (a user installs inside the machine, not on a
    //   Windows bind mount, which made npm install + setup take ~20 min here); over the cap the container is stopped first and its log kept (fixtures/guide-container.mjs)
    const r = runGuideContainer({ app, image: IMAGE, timeoutMs: 1_700_000, extra: ['--add-host', 'host.docker.internal:host-gateway'] });
    const out = r.out;
    assert.equal(r.status, 0, `${r.timedOut ? 'TIMED OUT (container stopped; its log follows)\n' : ''}${out.slice(-4000)}`);
    assert.match(out, /=== tools before\nno pg_dump/, 'the clean image has no pg_dump (the J08 case)');
    assert.match(out, /pg_dump \(PostgreSQL\) 16\./);
    assert.match(out, /backed up \d+ table\(s\), \d+ row\(s\)/);
    assert.match(out, /✓ .*dump matches its manifest/);
    assert.match(out, /✓ restored \d+ table\(s\), \d+ row\(s\) into a scratch database; schema and row counts match the backup/);
    assert.match(out, /TAMPER-REFUSED/);
    assert.doesNotMatch(out, /TAMPER-ACCEPTED/);
    assert.match(out, /restored \d+ table\(s\), \d+ row\(s\); schema and row counts match the export/);
    assert.match(out, /=== done/);
    const src = (await admin.query("SELECT count(*)::int AS n FROM users")).rows[0].n;
    const c = new pg.Client({ connectionString: Object.assign(new URL(url.href), { pathname: `/${restoredName}` }).href }); await c.connect();
    try {
      assert.equal((await c.query('SELECT count(*)::int AS n FROM users')).rows[0].n, src, 'the restored database has the same users');
      const g = (await c.query('SELECT has_table_privilege($1, $2, $3) AS ok', [runtimeRole, 'users', 'SELECT'])).rows[0].ok;
      assert.equal(g, true, 'migrate gave the runtime role its grants again');
    } finally { await c.end(); }
  } finally {
    await admin.query(`DROP DATABASE IF EXISTS "${restoredName}" WITH (FORCE)`).catch(() => {});
    await admin.end();
    rmSync(tmp, { recursive: true, force: true });
  }
});

// [2026-12-31 07:15 PM Johnny Chu - Chu Hoàng Anh] OB-L2 COMPOSE-BACKUP (backup option B) — the compose `backup` service (profile backup): the README blocks as written against the template stack
test('compose backup service: back up, check, verify and restore as the README says; the restored copy has the same tables and users', { skip: noDocker, timeout: 2_400_000 }, async () => {
  sweepStale(STACKS.bkc, { services: ['app', 'backup'] }); // [2027-01-01 12:26 AM Johnny Chu - Chu Hoàng Anh] OB-L3 L-388 (finding 2) — stacks of earlier killed runs of this test
  const { tmp, app, vendor } = packApp('oc-bkc-');
  // [2026-12-31 09:18 PM Johnny Chu - Chu Hoàng Anh] OB-L3 CATALOG-TARBALL (L-334) — keep the core tarballs the app needs, read from package.json (was a hand list without catalog)
  // [2026-12-31 10:31 PM Johnny Chu - Chu Hoàng Anh] OB-L2 COMPOSE-BACKUP — the backup image also needs the CLI (a devDependency), so devDependencies count too
  const pj = JSON.parse(readFileSync(path.join(app, 'package.json'), 'utf8'));
  keepCoreTarballs(vendor, { ...pj.dependencies, ...pj.devDependencies });
  fileDeps(app, true);
  const port = await new Promise((ok) => { const sv = netServer().listen(0, '127.0.0.1', () => { const { port: p } = sv.address(); sv.close(() => ok(p)); }); });
  const env = readFileSync(path.join(app, '.env.example'), 'utf8')
    .replace(/^POSTGRES_PASSWORD=.*$/m, `POSTGRES_PASSWORD=${randomBytes(18).toString('hex')}`).replace(/^JWT_SECRET=.*$/m, `JWT_SECRET=${randomBytes(32).toString('hex')}`).replace(/^APP_PORT=.*$/m, `APP_PORT=${port}`);
  writeFileSync(path.join(app, '.env'), env);
  const project = `bkc${randomBytes(3).toString('hex')}`;
  const image = `${project}-app:local`; const bimage = `${project}-backup:local`;
  const penv = { ...process.env, APP_IMAGE: image, BACKUP_IMAGE: bimage, COMPOSE_PROJECT_NAME: project };
  const dc = (args, timeout = 900_000) => spawnSync('docker', ['compose', '-p', project, ...args], { cwd: app, encoding: 'utf8', timeout, env: penv });
  // [2027-01-01 12:26 AM Johnny Chu - Chu Hoàng Anh] OB-L3 L-388 (finding 2) — the stack comes down from finally, or from the exit / signal hook if the run is cut short
  const teardown = teardownOnce(() => { dc(['--profile', 'backup', 'down', '-v'], 300_000); spawnSync('docker', ['image', 'rm', '-f', image, bimage], { encoding: 'utf8' }); rmSync(tmp, { recursive: true, force: true }); });
  try {
    const up = dc(['up', '-d', '--build', '--wait', 'app']);
    assert.equal(up.status, 0, (up.stdout + up.stderr).slice(-3000));
    const readme = readFileSync(path.join(app, 'README.md'), 'utf8');
    const run = (name) => { const r = spawnSync('sh', ['-c', `set -e\n${guideBlock(readme, name)}`], { cwd: app, encoding: 'utf8', timeout: 1_500_000, env: penv }); const out = r.stdout + r.stderr; assert.equal(r.status, 0, out.slice(-4000)); return out; };
    const out = run('compose-backup-guide');
    assert.match(out, /backed up \d+ table\(s\), \d+ row\(s\)/);
    assert.match(out, /✓ .*dump matches its manifest/);
    assert.match(out, /✓ restored \d+ table\(s\), \d+ row\(s\) into a scratch database; schema and row counts match the backup/);
    const rest = run('compose-restore-guide');
    assert.match(rest, /restored \d+ table\(s\), \d+ row\(s\); schema and row counts match the export/);
    const q = (db, sql) => { const x = dc(['exec', '-T', 'db', 'sh', '-c', `psql -U "$POSTGRES_USER" -d ${db} -Atc "${sql}"`], 60_000); assert.equal(x.status, 0, x.stdout + x.stderr); return x.stdout.trim(); };
    const tables = "SELECT count(*) FROM information_schema.tables WHERE table_schema NOT IN ('pg_catalog','information_schema')";
    const myDb = /^POSTGRES_DB=(.*)$/m.exec(env)[1];
    assert.equal(q('myapp_restored', tables), q(myDb, tables), 'same number of tables');
    assert.equal(q('myapp_restored', 'SELECT count(*) FROM users'), q(myDb, 'SELECT count(*) FROM users'), 'same users');
    const role = /^APP_RUNTIME_ROLE=(.*)$/m.exec(env)[1];
    assert.equal(q('myapp_restored', `SELECT has_table_privilege('${role}', 'users', 'SELECT')`), 't', 'migrate gave the runtime role its grants on the restored copy');
  } finally {
    teardown();
  }
});
