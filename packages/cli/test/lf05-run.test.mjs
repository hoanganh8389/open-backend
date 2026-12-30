// [2026-12-29 11:03 PM Johnny Chu - Chu Hoàng Anh] OB-L2-LF05 — LF-05 "Run Open Backend" in three commands (owner 2026-12-29, A; OB-L0 option B):
//   1. `npx --yes --package <cli tgz> bizcity init my-app && cd my-app`  2. `npm install && npm run setup`  3. `npm start`.
//   The template's `setup` runs migrate → install → bootstrap and `start` runs the server, both loading .env / .env.run only IF the files exist
//   (`--env-file-if-exists`): exported variables still win, and a container with no .env (Dockerfile `node main.mjs`, compose env) behaves as before.
//   Drift: the README blocks rendered by opensilk-growth must equal RUN_COMMANDS for the CLI version of this tree; until the release that carries
//   `setup` is published, the README must not show `npm run setup` at all (OB-L0 option B: no public command that fails on the published CLI).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { RUN_COMMANDS, runBlocks, splitRun, checkRunRecord } from '../scripts/measure-run3.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.join(HERE, '..', '..', '..');
const VER = JSON.parse(readFileSync(path.join(REPO, 'packages', 'cli', 'package.json'), 'utf8')).version;
const PKG = JSON.parse(readFileSync(path.join(REPO, 'templates', 'tarball-app', 'package.json'), 'utf8'));
const WIN = process.platform === 'win32';
const npm = (args, cwd, env) => spawnSync(WIN ? 'npm.cmd' : 'npm', args, { cwd, env, encoding: 'utf8', shell: WIN });

test('template scripts: setup = migrate → install → bootstrap, start = server; .env / .env.run only if present', () => {
  const s = PKG.scripts;
  assert.equal(s.migrate, 'node --env-file-if-exists=.env ops.mjs migrate');
  assert.equal(s['install-modules'], 'node --env-file-if-exists=.env ops.mjs install');
  assert.equal(s.bootstrap, 'node --env-file-if-exists=.env ops.mjs bootstrap');
  assert.equal(s.setup, 'npm run migrate && npm run install-modules && npm run bootstrap');
  assert.equal(s.start, 'node --env-file-if-exists=.env --env-file-if-exists=.env.run main.mjs');
  assert.match(readFileSync(path.join(REPO, 'templates', 'tarball-app', 'Dockerfile'), 'utf8'), /CMD \["node", "main\.mjs"\]/, 'the container still starts main.mjs directly');
});

test('behaviour on stubs: setup order, start reads .env + .env.run, exported variables win, no .env still runs', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'lf05-run-'));
  try {
    writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'x', private: true, type: 'module', scripts: PKG.scripts }));
    writeFileSync(path.join(dir, 'ops.mjs'), "import { appendFileSync } from 'node:fs'; appendFileSync('ops.log', `${process.argv[2]}:${process.env.DATABASE_URL ?? '-'}\\n`);\n");
    writeFileSync(path.join(dir, 'main.mjs'), "console.log(`MAIN ${process.env.DATABASE_URL ?? '-'} ${process.env.DB_SET_ROLE ?? '-'}`);\n");
    const base = { ...process.env }; delete base.DATABASE_URL; delete base.DB_SET_ROLE;
    // no .env at all (container / exported-env usage): runs, sees nothing
    let r = npm(['start', '--silent'], dir, base);
    assert.equal(r.status, 0, r.stdout + r.stderr); assert.match(r.stdout, /MAIN - -/);
    writeFileSync(path.join(dir, '.env'), 'DATABASE_URL=from-file\n');
    writeFileSync(path.join(dir, '.env.run'), 'DB_SET_ROLE=myapp_runtime\n');
    r = npm(['run', 'setup', '--silent'], dir, base);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.equal(readFileSync(path.join(dir, 'ops.log'), 'utf8'), 'migrate:from-file\ninstall:from-file\nbootstrap:from-file\n');
    r = npm(['start', '--silent'], dir, base);
    assert.match(r.stdout, /MAIN from-file myapp_runtime/);
    r = npm(['start', '--silent'], dir, { ...base, DATABASE_URL: 'exported' });
    assert.match(r.stdout, /MAIN exported myapp_runtime/, 'an exported variable wins over .env');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('RUN_COMMANDS: three lines, the CLI of this version, the app the template quick start would also create', () => {
  const c = RUN_COMMANDS(VER);
  assert.equal(c.length, 3);
  assert.equal(c[0], `npx --yes --package https://github.com/hoanganh8389/open-backend/releases/download/v${VER}/bizcity-cli-${VER}.tgz bizcity init my-app && cd my-app`);
  assert.deepEqual(c.slice(1), ['npm install && npm run setup', 'npm start']);
  assert.deepEqual(splitRun(c).map((x) => x.step), ['init', 'cd', 'install', 'setup', 'start-ready']);
  assert.throws(() => splitRun(['npm run other']), /does not know/);
});

test('README drift (en / vi / zh-CN): run block = RUN_COMMANDS of this version, or no `npm run setup` before that release', () => {
  const files = ['README.md', 'README.vi.md', 'README.zh-CN.md'].map((f) => [f, readFileSync(path.join(REPO, f), 'utf8')]);
  const shown = files.map(([f, t]) => [f, runBlocks(t)]);
  const count = shown.filter(([, b]) => b.length).length;
  assert.ok(count === 0 || count === 3, `run block in some languages only: ${shown.map(([f, b]) => `${f}=${b.length}`).join(' ')}`);
  for (const [f, blocks] of shown) {
    if (!blocks.length) { assert.doesNotMatch(files.find((x) => x[0] === f)[1], /npm run setup/, `${f}: \`npm run setup\` shown without the generated block`); continue; }
    assert.equal(blocks.length, 1, `${f}: one run block`);
    assert.deepEqual(blocks[0], RUN_COMMANDS(VER), `${f}: regenerate the README with opensilk-growth (run.mjs) for CLI ${VER}`);
  }
});

test('LF-05 timing record: measured RUN_COMMANDS of this version, clean tree, passing runs, summary matches', () => {
  const p = path.join(REPO, 'docs', 'receipts', 'LF-05-run3.json');
  const rep = JSON.parse(readFileSync(p, 'utf8'));
  assert.ok(rep.otherLoad && Array.isArray(rep.observedBefore) && rep.observedBefore.length, 'the record states what was seen before and the other load during the runs');
  // [2026-12-30 07:39 PM Johnny Chu - Chu Hoàng Anh] OB-L2-LF05-0918 — the published 0.9.18 CLI has no `setup` script (#1215 came after the tag),
  //   so the three commands cannot be measured on 0.9.18. The record says so (`notMeasurable` for exactly this version) and keeps the measured
  //   runs of the earlier version, checked against that version's commands. It does not pass for any other version: once the next release is
  //   in this tree, VER moves on and this test goes red until the three commands are measured on it.
  if (rep.version !== VER) {
    assert.equal(rep.notMeasurable?.version, VER, `record measured ${rep.version}, tree is ${VER}: measure again, or state why ${VER} cannot be measured`);
    assert.match(rep.notMeasurable.reason, new RegExp(`^${VER.replace(/\./g, '\\.')} not measurable: setup missing, waits for the next release`));
    assert.deepEqual(checkRunRecord(rep, RUN_COMMANDS(rep.version)), [], 'the earlier measurement stays valid for its own version');
    return;
  }
  assert.equal(rep.notMeasurable, undefined, 'a measured version is not also marked not measurable');
  assert.deepEqual(checkRunRecord(rep, RUN_COMMANDS(VER)), []);
});

test('checkRunRecord refuses a forged or stale record', () => {
  const good = { schema: 'lf05-run3@1', commands: RUN_COMMANDS(VER), source: { dirty: false }, machine: { os: 'x', cpu: 'x', node: 'x', npm: 'x', postgres: 'x' }, modes: { cold: { runs: [{ ok: true, steps: { init: 1, install: 2, setup: 3, 'start-ready': 4 }, total: 10 }] } } };
  const { summary } = checkRunRecord;
  good.modes.cold.summary = summary(good.modes.cold.runs);
  assert.deepEqual(checkRunRecord(good, RUN_COMMANDS(VER)), []);
  assert.match(checkRunRecord({ ...good, commands: ['npm start'] }, RUN_COMMANDS(VER)).join(), /another block/);
  assert.match(checkRunRecord({ ...good, source: { dirty: true } }, RUN_COMMANDS(VER)).join(), /dirty/);
  const bad = structuredClone(good); bad.modes.cold.summary.median.total = 1;
  assert.match(checkRunRecord(bad, RUN_COMMANDS(VER)).join(), /summary/);
});
