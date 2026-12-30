#!/usr/bin/env node
// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-31 03:59 AM Johnny Chu - Chu Hoàng Anh] OB-L3 OLD-NAME — the repository is open-backend (renamed from open-silk on 2026-12-27). Text a user
//   sees (CLI help and errors, the template apps and their READMEs, error hints, the console) names open-backend; "formerly open-silk" only where
//   it helps. This check fails on a new "open-silk" in that text.
//   Scope: tracked files under packages/*/src, packages/*/README.md, packages/cli/templates, templates/ (test folders excluded).
//   Not text a user sees: comment lines of code files (.ts .tsx .mjs .js: `//`, `/*`, ` * `, and a trailing ` // …`) and HTML comments in Markdown.
//   Stable identifiers, never renamed (allowed everywhere): OPENSILK_* variables, opensilk:* markers, opensilk.lock.json, Silk IDs
//   `hoanganh8389/open-silk:<id>`, failure-ledger ids `open-silk:L-<n>`, and the words "formerly open-silk".
//   ALLOW lists the other places a stable identifier is kept on purpose, each with its reason. Historical CHANGELOG / LOI-DA-GAP text is out of scope.
// [2026-12-31 04:44 AM Johnny Chu - Chu Hoàng Anh] OB-L3 OLD-NAME-3 — examples/ too (OB-L0): the sample apps people copy
//   Usage: node tools/kiem-ten-cu.mjs [--root <dir>] [--json] [--self-test]   exit 0 ĐẠT · 1 KHÔNG ĐẠT
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// [2026-12-31 04:37 AM Johnny Chu - Chu Hoàng Anh] OB-L3 OLD-NAME-2 — the brand spelling too (OB-L0): "OpenSilk" / "Open Silk" in user-facing text; allowed: the API name OpenSilkFooter and "formerly OpenSilk"
const OLD = /open-silk/i;
const BRAND = /OpenSilk|Open Silk/; // case-sensitive: the lowercase opensilk command, package names and topic are stable ids
const CODE = /\.(m?js|cjs|tsx?)$/;
/** Stable identifiers removed from a line before it is judged. */
const STABLE = [/OPENSILK_\w+/g, /opensilk:[\w.-]+/gi, /opensilk\.lock\.json/g, /hoanganh8389\/open-silk:/g, /\bopen-silk:L-\d+/g, /formerly `?open-silk`?/gi, /formerly (OpenSilk|Open Silk)/g, /\bOpenSilkFooter\b/g, /\bopenSilk(Label)?\b/g];
/** file ⇒ [substring of the line, reason]: a stable identifier kept on purpose. */
export const ALLOW = {
  'packages/cli/src/upgrade.mjs': [["'hoanganh8389/open-silk', 'hoanganh8389/open-backend'", 'OFFICIAL_REPOS: releases up to 0.9.17 name the old repo in their manifest'],
    ["github.com/hoanganh8389/open-silk/releases/", 'rewrites an old release address to the new one']],
  'packages/cli/src/release-gate.mjs': [["scope: 'open-silk'", 'evidence ledger scope id read back by older ledgers']],
  'packages/cli/src/inheritance.mjs': [["op('open-silk'", 'inheritance profile owner id']],
  'packages/testing/src/evidence/chuan-ghim.ts': [['"repo": "open-silk"', 'pinned evidence standard: repo id in recorded ledgers']],
  'templates/minimal-app/bizcity.template.json': [['"source": "hoanganh8389/open-silk"', 'template provenance written into every app lock']],
  'templates/item-business-app/bizcity.template.json': [['"source": "hoanganh8389/open-silk"', 'template provenance written into every app lock']],
  'examples/personal-assets/bizcity.template.json': [['"source": "hoanganh8389/open-silk"', 'template provenance written into every app lock']],
  'templates/item-lifecycle-app/bizcity.template.json': [['"source": "hoanganh8389/open-silk"', 'template provenance written into every app lock']],
  'packages/cli/README.md': [['folder named `open-silk`', 'tells an old clone where it may still be']],
  'packages/module-sdk/API.md': [['repo lúc đó tên `open-silk`', 'history: the name when the document was written']],
};

export function inScope(f) {
  if (/(^|\/)test\//.test(f)) return false;
  return /^packages\/[^/]+\/src\//.test(f) || /^packages\/[^/]+\/README\.md$/.test(f) || /^packages\/[^/]+\/API\.md$/.test(f) || f.startsWith('packages/cli/templates/') || f.startsWith('templates/') || f.startsWith('examples/');
}

/** Lines of one file that show the old name to a user (1-based). */
export function oldNameLines(file, text) {
  const allow = ALLOW[file] ?? [];
  const code = CODE.test(file); const md = /\.md(\.tpl)?$/.test(file);
  const out = [];
  let inBlock = false;
  text.split(/\r?\n/).forEach((raw, i) => {
    let line = raw;
    if (code) {
      const t = line.trim();
      if (inBlock) { if (t.includes('*/')) inBlock = false; return; }
      if (t.startsWith('/*') && !t.includes('*/')) { inBlock = true; return; }
      if (t.startsWith('//') || t.startsWith('*') || t.startsWith('/*')) return;
      line = line.replace(/\s\/\/\s.*$/, '');
    }
    if (md) line = line.replace(/<!--.*?-->/g, '');
    for (const re of STABLE) line = line.replace(re, '');
    if (!OLD.test(line) && !BRAND.test(line)) return;
    if (allow.some(([s]) => raw.includes(s))) return;
    out.push({ line: i + 1, text: raw.trim().slice(0, 200) });
  });
  return out;
}

export function scan(root = ROOT) {
  const ls = spawnSync('git', ['-C', root, 'ls-files'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (ls.status !== 0) throw new Error(`git ls-files: ${ls.stderr}`);
  const hits = [];
  for (const f of ls.stdout.split('\n').filter(Boolean).filter(inScope)) {
    let text; try { text = readFileSync(path.join(root, f), 'utf8'); } catch { continue; }
    if (text.includes('\0')) continue;
    for (const h of oldNameLines(f, text)) hits.push({ file: f, ...h });
  }
  return hits;
}

function selfTest() {
  const cases = [
    ['packages/cli/src/a.mjs', "throw usage('no open-silk checkout')", 1],
    ['packages/cli/src/a.mjs', '// comment about open-silk', 0],
    ['packages/cli/src/a.mjs', "x(); // open-silk note", 0],
    ['packages/cli/src/a.mjs', "set OPENSILK_CORE_DIR or use hoanganh8389/open-silk:trust.x", 0],
    ['packages/cli/src/a.mjs', "'open-backend checkout (formerly open-silk)'", 0],
    ['packages/cli/src/a.mjs', "failureId 'open-silk:L-12'", 0],
    ['templates/x/README.md', 'Clone open-silk first.', 1],
    ['templates/x/README.md', '<!-- stamp: open-silk --> text', 0],
    ['templates/x/.env.example', '# folder of your open-silk clone', 1],
    ['templates/x/web/main.mjs', "h('span', null, 'OpenSilk · dev')", 1],
    ['templates/x/web/main.mjs', "import { OpenSilkFooter } from '@bizcity/web-shell/footer.js';", 0],
    ['packages/x/README.md', 'Part of Open Backend (formerly OpenSilk).', 0],
    ['packages/x/README.md', 'The Open Silk footer.', 1],
    ['templates/x/README.md', 'Ask your agent to use `opensilk-init` and add the topic `opensilk`.', 0],
    ['packages/cli/src/upgrade.mjs', "export const OFFICIAL_REPOS = Object.freeze(['hoanganh8389/open-silk', 'hoanganh8389/open-backend']);", 0],
  ];
  const bad = cases.filter(([f, t, n]) => oldNameLines(f, t).length !== n);
  const scope = [['templates/x/test/a.mjs', false], ['packages/cli/src/a.mjs', true], ['packages/cli/test/a.mjs', false], ['tools/a.mjs', false], ['examples/x/web/app.mjs', true]].filter(([f, w]) => inScope(f) !== w);
  if (bad.length || scope.length) { console.log(`kiem-ten-cu --self-test: ${bad.length + scope.length} ca sai: ${JSON.stringify([...bad, ...scope])} — KHÔNG ĐẠT`); return 1; }
  console.log(`kiem-ten-cu --self-test: ${cases.length + 4} ca — ĐẠT`); return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2);
  if (argv.includes('--self-test')) process.exit(selfTest());
  const ri = argv.indexOf('--root');
  const hits = scan(ri >= 0 ? path.resolve(argv[ri + 1]) : ROOT);
  if (argv.includes('--json')) console.log(JSON.stringify(hits, null, 2));
  else for (const h of hits) console.log(`${h.file}:${h.line}: ${h.text}`);
  console.log(`kiem-ten-cu: ${hits.length} chỗ người dùng còn thấy tên cũ (open-silk, OpenSilk, Open Silk) — ${hits.length ? 'KHÔNG ĐẠT: đổi thành open-backend / Open Backend (thêm "formerly …" khi có ích); định danh ổn định thì thêm vào ALLOW kèm lý do' : 'ĐẠT'}`);
  process.exit(hits.length ? 1 : 0);
}
