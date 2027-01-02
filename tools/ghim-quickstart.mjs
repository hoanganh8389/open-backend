// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2027-01-01 05:54 PM Johnny Chu - Chu Hoàng Anh] OB-L1 L-394 — the quick-start URLs of the READMEs pin the version being released.
//   v0.9.19 shipped with every README quick start still on …/v0.9.18/bizcity-cli-0.9.18.tgz: "as written" installed the old release.
//   One list of files, one reader of the pins; used by measure-quickstart (--release) and kiem-ban-phat-hanh.
import { readFileSync } from 'node:fs';
import path from 'node:path';

/** Files whose quick start a newcomer copies: the READMEs of the repo and of the tarball-app template. */
export const QUICKSTART_FILES = ['README.md', 'README.vi.md', 'README.zh-CN.md', 'templates/tarball-app/README.md'];

const PIN = /releases\/download\/v(\d+\.\d+\.\d+)\/bizcity-([a-z-]+)-(\d+\.\d+\.\d+)\.tgz/g;

/** Every release tarball URL in `text`: { line, tag, pkg, version } (tag = the vX.Y.Z folder, version = the file name's). */
export function releasePins(text) {
  const out = [];
  text.split('\n').forEach((l, i) => { for (const m of l.matchAll(PIN)) out.push({ line: i + 1, tag: m[1], pkg: m[2], version: m[3] }); });
  return out;
}

// [2027-01-02 07:32 PM Johnny Chu - Chu Hoàng Anh] OB-L1 L-394 (OB-L0 2027-01-02) — the source-archive route (templates/tarball-app README, "the same instance without init")
//   stayed on v0.9.18 after 0.9.19 because only release tarball URLs were read. The archive URL and the folder it unpacks to are pins as well.
const ARCHIVE = /open-backend\/archive\/refs\/tags\/v(\d+\.\d+\.\d+)\.tar\.gz/g;
const ARCHIVE_DIR = /(?<![\w/.-])open-backend-(\d+\.\d+\.\d+)\//g;

/** Source-archive pins in `text`: { line, kind: 'archive' | 'folder', version }. */
export function archivePins(text) {
  const out = [];
  text.split('\n').forEach((l, i) => {
    for (const m of l.matchAll(ARCHIVE)) out.push({ line: i + 1, kind: 'archive', version: m[1] });
    for (const m of l.matchAll(ARCHIVE_DIR)) out.push({ line: i + 1, kind: 'folder', version: m[1] });
  });
  return out;
}

/** Problems of one file's text against `version` (no leading v): a file with no pin, or a pin on another version. */
export function pinProblems(file, text, version) {
  const pins = releasePins(text);
  if (!pins.length) return [`${file}: no release tarball URL in the quick start (expected …/v${version}/bizcity-cli-${version}.tgz)`];
  return [...pins.filter((p) => p.tag !== version || p.version !== version)
    .map((p) => `${file}:${p.line}: quick start pins v${p.tag}/bizcity-${p.pkg}-${p.version}.tgz, the release is ${version} — change it to v${version}/bizcity-${p.pkg}-${version}.tgz`),
  ...archivePins(text).filter((p) => p.version !== version).map((p) => (p.kind === 'archive'
    ? `${file}:${p.line}: source archive pins v${p.version}, the release is ${version} — change it to v${version}`
    : `${file}:${p.line}: source archive folder open-backend-${p.version}/, the release is ${version} — change it to open-backend-${version}/`))]
    .sort((a, b) => Number(a.split(':')[1]) - Number(b.split(':')[1]));
}

/** Problems of every QUICKSTART_FILES file under `repo` against `version`. A missing file is a problem. */
export function quickstartPinProblems(repo, version) {
  return QUICKSTART_FILES.flatMap((f) => {
    let text; try { text = readFileSync(path.join(repo, f), 'utf8'); } catch { return [`${f}: missing`]; }
    return pinProblems(f, text, version);
  });
}
