// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2027-01-01 05:54 PM Johnny Chu - Chu Hoàng Anh] OB-L1 L-394 — v0.9.19 shipped with every README quick start on the v0.9.18 CLI.
//   (1) the READMEs pin the version of this tree; (2) measure-quickstart --release vX refuses a README that pins another version;
//   (3) kiem-ban-phat-hanh fails a release whose repo READMEs pin another version.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { QUICKSTART_FILES, pinProblems, quickstartPinProblems, releasePins } from '../../../tools/ghim-quickstart.mjs';
import { releasePinGuard } from '../scripts/measure-quickstart.mjs';
import { makeReleaseIn } from './_release-fixture.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.join(HERE, '..', '..', '..');
const VER = JSON.parse(readFileSync(path.join(HERE, '..', 'package.json'), 'utf8')).version;
const tmp = mkdtempSync(path.join(tmpdir(), 'l394-'));
after(() => rmSync(tmp, { recursive: true, force: true }));
const url = (v) => `https://github.com/hoanganh8389/open-backend/releases/download/v${v}/bizcity-cli-${v}.tgz`;

test('L-394 the quick-start READMEs of this tree pin the CLI of this version', () => {
  assert.deepEqual(quickstartPinProblems(REPO, VER), []);
  for (const f of QUICKSTART_FILES) assert.ok(releasePins(readFileSync(path.join(REPO, f), 'utf8')).length > 0, `${f} has a pin`);
});

test('L-394 pinProblems: another tag, another file version, no pin at all', () => {
  assert.deepEqual(pinProblems('R.md', `npx --package ${url('1.2.3')} bizcity init x`, '1.2.3'), []);
  assert.match(pinProblems('R.md', `a\nnpx --package ${url('1.2.2')} bizcity init x`, '1.2.3')[0], /^R\.md:2: quick start pins v1\.2\.2\/bizcity-cli-1\.2\.2\.tgz, the release is 1\.2\.3/);
  assert.equal(pinProblems('R.md', 'npx --package https://github.com/hoanganh8389/open-backend/releases/download/v1.2.3/bizcity-cli-1.2.2.tgz', '1.2.3').length, 1);
  assert.match(pinProblems('R.md', 'no url here', '1.2.3')[0], /no release tarball URL/);
});

// [2027-01-02 07:32 PM Johnny Chu - Chu Hoàng Anh] OB-L1 L-394 (OB-L0 2027-01-02) — the tarball-app README's second route (folder from the source archive) still named v0.9.18
//   after 0.9.19: the reader knew only release tarball URLs. Archive URLs and the open-backend-X.Y.Z/ folder they unpack to are pins too.
test('L-394 pinProblems: a source archive URL or its unpacked folder on another version is a pin problem', () => {
  const route = (v) => `${url('1.2.3')}\ncurl -sSL -o ob.tgz https://github.com/hoanganh8389/open-backend/archive/refs/tags/v${v}.tar.gz\ntar -xzf ob.tgz open-backend-${v}/templates/tarball-app\nmv open-backend-${v}/templates/tarball-app myapp\n`;
  assert.deepEqual(pinProblems('R.md', route('1.2.3'), '1.2.3'), []);
  const p = pinProblems('R.md', route('1.2.2'), '1.2.3');
  assert.equal(p.length, 3, p.join('\n'));
  assert.match(p[0], /^R\.md:2: source archive pins v1\.2\.2, the release is 1\.2\.3 — change it to v1\.2\.3/);
  assert.match(p[1], /^R\.md:3: source archive folder open-backend-1\.2\.2\//);
});

test('L-394 measure-quickstart --release vX refuses a README quick start that pins another version', () => {
  const readme = (v) => `<!-- bizcity:quickstart:start -->\n\`\`\`bash\nDATABASE_URL=postgres://o:p@127.0.0.1:5432/myapp npx --yes --package ${url(v)} bizcity init myapp\ncd myapp\n\`\`\`\n<!-- bizcity:quickstart:end -->\n`;
  assert.throws(() => releasePinGuard('v0.9.19', readme('0.9.18')), /README quick start pins v0\.9\.18.*--release v0\.9\.19/s);
  assert.doesNotThrow(() => releasePinGuard('v0.9.19', readme('0.9.19')));
  assert.doesNotThrow(() => releasePinGuard(null, readme('0.9.18')), 'no --release: the packed tree replaces the URL');
});

// fixture repo: packages/cli/package.json + the four quick-start files
function repoAt(name, version, pinned) {
  const r = path.join(tmp, name);
  mkdirSync(path.join(r, 'packages', 'cli'), { recursive: true }); mkdirSync(path.join(r, 'templates', 'tarball-app'), { recursive: true });
  writeFileSync(path.join(r, 'packages', 'cli', 'package.json'), JSON.stringify({ name: '@bizcity/cli', version }));
  for (const f of QUICKSTART_FILES) writeFileSync(path.join(r, f), `npx --yes --package ${url(pinned)} bizcity init myapp\n`);
  return r;
}
const check = (rel, repo) => spawnSync(process.execPath, [path.join(REPO, 'tools', 'kiem-ban-phat-hanh.mjs'), rel, '--json', '--chua-ky', '--chua-g19', '--repo', repo] /* [2027-01-01 09:58 PM Johnny Chu - Chu Hoàng Anh] OB-L1 L-423 — fixture release, no G19 receipt */, { encoding: 'utf8' });

test('L-394 kiem-ban-phat-hanh fails a release whose repo READMEs pin another version', () => {
  const rel = path.join(tmp, 'rel'); mkdirSync(rel); makeReleaseIn(rel, '7.7.7');
  const bad = check(rel, repoAt('bad', '7.7.7', '7.7.6'));
  assert.equal(bad.status, 1, bad.stdout + bad.stderr);
  const errs = JSON.parse(bad.stdout).errors;
  assert.equal(errs.filter((e) => /quick start pins v7\.7\.6/.test(e)).length, QUICKSTART_FILES.length, errs.join('\n'));
  const good = check(rel, repoAt('good', '7.7.7', '7.7.7'));
  assert.equal(good.status, 0, good.stdout + good.stderr);
  // the repo is at another version (checking an older release from a newer tree): the READMEs are not compared, and it says so
  const other = check(rel, repoAt('other', '7.7.8', '7.7.8'));
  assert.equal(other.status, 0, other.stdout + other.stderr);
  assert.match(other.stderr, /README quick start not checked: the repo is at 7\.7\.8, the release is 7\.7\.7/);
});

// [2027-01-01 06:34 PM Johnny Chu - Chu Hoàng Anh] OB-L1 L-394 — the run3 receipt says where its packages came from (v0.9.19 run on --rel release assets said "just packed")
test('L-394 measure-run3 receipt: --rel is not called "packed by this run", and lists each tgz sha256', async () => {
  const { substitutionText, relPackages } = await import('../scripts/measure-run3.mjs');
  assert.match(substitutionText(false), /--rel folder \(not packed by this run/);
  assert.doesNotMatch(substitutionText(false), /just packed/);
  assert.match(substitutionText(true), /this run packed from this tree/);
  const d = path.join(tmp, 'relpk'); mkdirSync(d); writeFileSync(path.join(d, 'bizcity-cli-1.0.0.tgz'), 'x'); writeFileSync(path.join(d, 'SHA256SUMS'), 'y');
  assert.deepEqual(await relPackages(d), { 'bizcity-cli-1.0.0.tgz': '2d711642b726b04401627ca9fbac32f5c8530fb1903cc4db02258717921a4881' });
});
