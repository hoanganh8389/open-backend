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

/** Problems of one file's text against `version` (no leading v): a file with no pin, or a pin on another version. */
export function pinProblems(file, text, version) {
  const pins = releasePins(text);
  if (!pins.length) return [`${file}: no release tarball URL in the quick start (expected …/v${version}/bizcity-cli-${version}.tgz)`];
  return pins.filter((p) => p.tag !== version || p.version !== version)
    .map((p) => `${file}:${p.line}: quick start pins v${p.tag}/bizcity-${p.pkg}-${p.version}.tgz, the release is ${version} — change it to v${version}/bizcity-${p.pkg}-${version}.tgz`);
}

/** Problems of every QUICKSTART_FILES file under `repo` against `version`. A missing file is a problem. */
export function quickstartPinProblems(repo, version) {
  return QUICKSTART_FILES.flatMap((f) => {
    let text; try { text = readFileSync(path.join(repo, f), 'utf8'); } catch { return [`${f}: missing`]; }
    return pinProblems(f, text, version);
  });
}
