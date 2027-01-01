// [2027-01-01 10:49 PM Johnny Chu - Chu Hoàng Anh] OB-L3 L-428 — journey-run read only the flags it knew and ran the default journeys for anything
//   else: `node tools/journey-run.mjs --help` started Docker (network, PostgreSQL and consumer containers) and ran J01, J04, J07 (OB-L3, 2027-01-01).
//   An unknown flag, a flag missing its value or a stray word must exit 2 with the usage and start nothing; --help prints the usage and exits 0.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const RUNNER = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../tools/journey-run.mjs');
const R = await import(pathToFileURL(RUNNER).href);

test('L-428: parseArgs knows the flags and refuses the rest', () => {
  assert.equal(typeof R.parseArgs, 'function', 'journey-run exports parseArgs');
  const ok = R.parseArgs(['--journeys', 'J01,J03', '--write', '--record', 'J03', '--keep']);
  assert.deepEqual(ok.ids, ['J01', 'J03']);
  assert.equal(ok.write, true); assert.equal(ok.keep, true); assert.deepEqual(ok.record, ['J03']);
  assert.deepEqual(R.parseArgs([]).ids, ['J01', 'J04', 'J07']);
  assert.equal(R.parseArgs(['--help']).help, true);
  assert.equal(R.parseArgs(['-h']).help, true);
  for (const bad of [['--bogus'], ['--journeys'], ['--journeys', '--write'], ['J01'], ['--record'], ['--out']]) {
    assert.throws(() => R.parseArgs(bad), (e) => e.usage === true && /journey-run/.test(e.message), `refused: ${bad.join(' ')}`);
  }
});

test('L-428: the CLI exits 2 with the usage on an unknown flag and 0 on --help, without starting Docker', () => {
  assert.equal(typeof R.parseArgs, 'function', 'journey-run exports parseArgs'); // red before: do not spawn a runner that would start Docker
  const env = { ...process.env, PATH: '' }; // no docker reachable: a runner that got past argument checks would fail differently
  const bad = spawnSync(process.execPath, [RUNNER, '--bogus'], { encoding: 'utf8', env, timeout: 30_000 });
  assert.equal(bad.status, 2, bad.stderr);
  assert.match(bad.stderr, /unknown option --bogus/);
  assert.match(bad.stderr, /Usage: node tools\/journey-run\.mjs/);
  assert.doesNotMatch(bad.stderr, /\[journey-run [0-9a-f]{8}\]/, 'no run was started');
  const help = spawnSync(process.execPath, [RUNNER, '--help'], { encoding: 'utf8', env, timeout: 30_000 });
  assert.equal(help.status, 0, help.stderr);
  assert.match(help.stdout, /Usage: node tools\/journey-run\.mjs/);
  assert.doesNotMatch(help.stderr, /\[journey-run [0-9a-f]{8}\]/);
});
