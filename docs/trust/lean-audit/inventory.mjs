#!/usr/bin/env node
// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2027-01-01 12:40 AM Johnny Chu - Chu Hoàng Anh] LEAN-AUDIT — read-only inventory of every tracked JS / TS file at HEAD (one record per file). Changes no source file.
//   node docs/trust/lean-audit/inventory.mjs <scan-wide.json> <out-dir> [reviewed.json]
//   scan-wide.json = report of code-quality-check scan with paths widened to tools / examples / templates and jscpd formats + javascript, jsx (in memory only).
//   Needs tools/lean-code/node_modules (pinned typescript). Automatic fields are static heuristics; what the machine cannot tell is UNKNOWN.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const [scanFile, outDir, reviewedFile] = process.argv.slice(2);
const ts = createRequire(path.resolve('tools/lean-code/package.json'))('typescript');
const git = (...a) => execFileSync('git', a, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
const CODE = /\.(m|c)?(j|t)sx?$/;
const tree = git('ls-tree', '-r', '-l', 'HEAD').split('\n').filter(Boolean).map((l) => {
  const [meta, file] = l.split('\t'); const [mode, , sha, size] = meta.split(/\s+/);
  return { file, mode, sha, bytes: Number(size) || 0 };
});
const all = new Set(tree.map((t) => t.file));
const read = (f) => readFileSync(f, 'utf8');
const scan = JSON.parse(read(scanFile));
const reviewed = reviewedFile ? JSON.parse(read(reviewedFile)) : {};
const debt = new Set(JSON.parse(read('tools/lean-code/no.json')).known.map((k) => k.fp));

const category = (f) => {
  if (/(^|\/)vendor\//.test(f)) return 'vendor';
  if (/(^|\/)(dist|build|generated)\//.test(f)) return 'generated';
  if (/(^|\/)fixtures?\//.test(f)) return 'fixture';
  if (/(^|\/)tests?\/|\.(test|spec)\./.test(f)) return /(^|\/)_|helper/.test(f) ? 'test-helper' : 'test';
  if (f.startsWith('docs/')) return 'docs-evidence';
  if (f.startsWith('tools/')) return 'tool';
  if (f.startsWith('templates/') || f.startsWith('skills/')) return 'template';
  if (f.startsWith('examples/')) return 'example';
  if (/^packages\/[^/]+\/(src|bin)\//.test(f)) return 'runtime';
  if (/^packages\/[^/]+\/templates\//.test(f)) return 'template';
  if (/^packages\/[^/]+\/(scripts|db)\//.test(f)) return 'tool';
  return 'unknown';
};
const moduleKey = (f) => f.split('/').slice(0, /^(packages|templates|examples)\//.test(f) ? 2 : 1).join('/');

const manifests = tree.filter((t) => t.file.endsWith('package.json')).map((t) => ({ dir: path.posix.dirname(t.file), pj: JSON.parse(read(t.file)) }));
const byName = new Map(manifests.filter((m) => m.pj.name).map((m) => [m.pj.name, m]));
const shipped = (f) => {
  const m = manifests.find((x) => x.dir.startsWith('packages/') && f.startsWith(`${x.dir}/`));
  if (!m) return 'no-package';
  if (m.pj.private) return 'private';
  if (!m.pj.files) return 'yes (package has no "files" list)';
  const rel = f.slice(m.dir.length + 1);
  if (m.pj.files.some((e) => rel === e || rel.startsWith(`${e}/`))) return 'yes';
  return rel.startsWith('src/') && m.pj.files.includes('dist') ? 'built' : 'no';
};

const candidates = (base) => {
  const stem = base.replace(/\.(m|c)?jsx?$/, '');
  return [base, `${stem}.ts`, `${stem}.tsx`, `${stem}.mts`, `${base}.ts`, `${base}.mjs`, `${base}/index.ts`, `${base}/index.mjs`];
};
const resolve = (from, spec) => {
  if (spec.startsWith('.')) {
    const joined = path.posix.join(path.posix.dirname(from), spec);
    // Tests import the built output (../dist/x.js): map it back to the source file.
    return [joined, joined.replace(/(^|\/)dist\//, '$1src/').replace(/\.d\.ts$/, '.ts')].flatMap(candidates).find((c) => all.has(c));
  }
  const [scope, name, ...sub] = spec.split('/');
  const m = scope?.startsWith('@') ? byName.get(`${scope}/${name}`) : undefined;
  if (!m) return undefined;
  const key = sub.length ? `./${sub.join('/')}` : '.';
  let target = m.pj.exports?.[key];
  while (target && typeof target === 'object') target = target.import ?? target.default ?? target.types ?? Object.values(target)[0];
  const guess = target ?? (sub.length ? `./src/${sub.join('/')}` : './src/index');
  return candidates(path.posix.join(m.dir, guess.replace(/^\.\/dist\//, './src/').replace(/\.d\.ts$/, '.ts'))).find((c) => all.has(c));
};

const isDecl = (n) => ts.canHaveModifiers(n) && ts.getModifiers(n)?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
const exportsOf = (sf) => sf.statements.flatMap((n) => {
  if (ts.isExportDeclaration(n)) return n.exportClause?.elements?.map((e) => e.name.text) ?? [`* from ${n.moduleSpecifier?.text}`];
  if (ts.isExportAssignment(n)) return ['default'];
  if (!isDecl(n)) return [];
  return n.declarationList?.declarations.map((d) => d.name.getText(sf)) ?? [n.name?.text ?? 'default'];
});
const sloc = (sf) => {
  const lines = new Set();
  const walk = (n) => {
    const kids = n.getChildren(sf).filter((c) => c.kind < ts.SyntaxKind.FirstJSDocNode || c.kind > ts.SyntaxKind.LastJSDocNode);
    if (!kids.length && n.kind !== ts.SyntaxKind.EndOfFileToken && n.getWidth(sf)) {
      const a = sf.getLineAndCharacterOfPosition(n.getStart(sf)).line; const b = sf.getLineAndCharacterOfPosition(n.end).line;
      for (let i = a; i <= b; i += 1) lines.add(i);
    }
    kids.forEach(walk);
  };
  walk(sf);
  return lines.size;
};

const info = new Map();
for (const t of tree.filter((x) => CODE.test(x.file) && x.mode !== '120000')) {
  const text = read(t.file);
  const sf = ts.createSourceFile(t.file, text, ts.ScriptTarget.Latest, true);
  const specs = ts.preProcessFile(text, true, true).importedFiles.map((i) => i.fileName);
  const urls = [...text.matchAll(/new URL\(\s*['"](\.[^'"]+)['"]\s*,\s*import\.meta\.url/g)].map((m) => m[1]);
  const deps = [...new Set([...specs, ...urls].map((s) => resolve(t.file, s)).filter(Boolean))];
  info.set(t.file, {
    ...t, text, deps, external: [...new Set(specs.filter((s) => !s.startsWith('.') && !s.startsWith('@bizcity/')))],
    dynamic: (text.match(/\b(import|require)\(\s*(?!['"])/g) ?? []).length,
    exports: exportsOf(sf), loc: text.split('\n').length - (text.endsWith('\n') ? 1 : 0), sloc: sloc(sf),
    effects: [['process', /process\.(exit|env|argv)/], ['fs-write', /\b(writeFile|rm|mkdir|unlink)(Sync)?\(/], ['spawn', /\b(spawn|exec)(File)?(Sync)?\(/], ['network', /\bfetch\(|createServer\(/], ['sql', /\b(SELECT|INSERT|UPDATE|DELETE)\b[\s\S]{0,80}\b(FROM|INTO|SET)\b/]].filter(([, r]) => r.test(text)).map(([n]) => n),
    checked: /\/\/\s*@ts-check/.test(text), jsdoc: (text.match(/\/\*\*/g) ?? []).length,
  });
}

const incoming = new Map([...info.keys()].map((f) => [f, []]));
for (const [f, i] of info) for (const d of i.deps) incoming.get(d)?.push(f);
// Textual references: a file named in config, scripts, docs or a string literal (spawned tools, served assets). Weak evidence, listed apart.
const texts = tree.filter((t) => /\.(json|jsonl|ya?ml|md|sh|html|mjs|cjs|js|ts|tsx|cfg)$/.test(t.file) && t.bytes < 2_000_000 && !/(^|\/)lean-audit\//.test(t.file)).map((t) => [t.file, info.get(t.file)?.text ?? read(t.file)]);
const mentions = (f) => {
  const base = path.posix.basename(f);
  const needle = /^(index|main|core|app|run|ops|step|serve|server|doctor)\./.test(base) ? f.split('/').slice(-2).join('/') : base;
  return texts.filter(([p, body]) => p !== f && body.includes(needle)).map(([p]) => p);
};
const pinned = new Set();
const pinFiles = texts.filter(([p]) => /^docs\/(trust|receipts|backend-maturity|scoreboard)\/.*\.jsonl?$|^docs\/silk\//.test(p));
for (const [f] of info) if (pinFiles.some(([, body]) => body.includes(f))) pinned.add(f);

const findings = new Map();
const clones = new Map();
for (const x of scan.findings) {
  if (x.rule === 'jscpd:clone') {
    const [a, b] = x.anchor.split(' #')[0].split(' ~ ');
    for (const [p, q] of [[a, b], [b, a]]) clones.set(p, [...(clones.get(p) ?? []), `${q} (${x.measure} lines)`]);
  } else findings.set(x.path, [...(findings.get(x.path) ?? []), { rule: x.rule.replace('eslint:', ''), line: x.line, measure: x.measure, ledgered: debt.has(x.fp) }]);
}
const inScan = (f) => /^(packages\/[^/]+\/src|tools|examples|templates)\//.test(f) && !/(^|\/)(tests?|fixtures)\/|\.(test|spec)\.|\.d\.ts$|^tools\/lean-code\//.test(f);
const isTestGlob = (f) => /^(packages\/[^/]+|templates\/[^/]+|examples\/personal-assets)\/test\/[^/]+\.test\.mjs$/.test(f);

const records = [...info].map(([f, i]) => {
  const cat = category(f);
  const inc = incoming.get(f);
  const text = inc.length ? [] : mentions(f);
  const fd = findings.get(f) ?? [];
  const dup = [...new Set(clones.get(f) ?? [])];
  const bin = manifests.some((m) => [m.pj.bin ?? {}].flatMap((b) => (typeof b === 'string' ? [b] : Object.values(b))).some((p) => path.posix.join(m.dir, p) === f));
  const reach = inc.length ? 'imported' : isTestGlob(f) ? 'test-glob' : bin ? 'bin' : text.length ? 'named-only' : 'no-static-ref';
  const testedBy = inc.filter((p) => category(p).startsWith('test'));
  const big = i.sloc > 400;
  const risk = cat === 'runtime' && /(auth|authz|tenant|rls|migrat|ledger|release|sign|backup|restore|sync)/i.test(f) ? 'high' : cat === 'runtime' && (big || fd.length) ? 'medium' : 'low';
  let [rec, why, status] = ['KEEP', `reachable (${reach}); no finding in the wide scan`, 'TRIAGED_AUTO'];
  if (!inScan(f)) why = `reachable (${reach}); outside complexity / clone scan, content not judged`;
  if (cat === 'vendor' || cat === 'generated') [rec, why] = ['KEEP', 'third-party / generated: change through its generator, never by hand'];
  else if (cat === 'docs-evidence') [rec, why] = ['KEEP', `documentation / evidence file${pinned.has(f) ? '; referenced by a receipt or ledger' : ''}`];
  else if (fd.length || dup.length || big) [rec, why, status] = ['DEFER', [fd.length && `${fd.length} complexity finding(s)`, dup.length && `${dup.length} clone partner(s)`, big && `${i.sloc} SLOC`].filter(Boolean).join(', '), 'NEEDS_DEEP_READ'];
  else if (reach === 'no-static-ref') [rec, why, status] = ['DEFER', 'no static reference found; not proof of dead code', 'NEEDS_DEEP_READ'];
  else if (risk === 'high') status = 'NEEDS_DEEP_READ';
  if (!inScan(f) && status === 'TRIAGED_AUTO' && !['vendor', 'generated', 'docs-evidence'].includes(cat)) status = 'INDEXED';
  const base = {
    path: f, blob_sha: i.sha, extension: path.posix.extname(f), category: cat, owner_lane: 'UNKNOWN', module_key: moduleKey(f), bytes: i.bytes, loc: i.loc, sloc: i.sloc,
    shipped: shipped(f), public_exports: i.exports, incoming_refs: inc.length ? inc : text.slice(0, 8), outgoing_deps: [...i.deps, ...i.external], dynamic_refs: i.dynamic,
    runtime_side_effects: i.effects, framework_reuse: 'UNKNOWN', duplicate_candidates: dup, complexity_findings: fd,
    type_safety: /tsx?$/.test(f) ? 'typescript' : i.checked ? 'js + ts-check' : i.jsdoc ? 'js + jsdoc (unchecked)' : 'js, unchecked',
    coverage_status: cat.startsWith('test') ? 'is-test' : testedBy.length ? `imported by ${testedBy.length} test file(s)` : 'no direct test import (indirect coverage UNKNOWN)',
    evidence_integrity: pinned.has(f) ? 'path referenced by receipt / ledger / Silk' : 'none found',
    risk, recommendation: rec, rationale: why, evidence_refs: [reach], prerequisite: '', proposed_tests: testedBy.slice(0, 5), audit_status: status,
  };
  return { ...base, ...reviewed[f] };
}).sort((a, b) => a.path.localeCompare(b.path));

const head = git('rev-parse', 'HEAD').trim();
writeFileSync(path.join(outDir, 'FILE-AUDIT-INVENTORY.jsonl'), `${records.map((r) => JSON.stringify(r)).join('\n')}\n`);
const cols = ['path', 'blob_sha', 'category', 'module_key', 'bytes', 'loc', 'sloc', 'shipped', 'risk', 'recommendation', 'audit_status', 'rationale'];
const cell = (v) => `"${String(v).replaceAll('"', '""')}"`;
writeFileSync(path.join(outDir, 'FILE-AUDIT-INVENTORY.csv'), `${[cols.join(','), ...records.map((r) => cols.map((c) => cell(r[c])).join(','))].join('\n')}\n`);

const sum = (key) => records.reduce((m, r) => {
  const k = typeof key === 'function' ? key(r) : r[key];
  const v = (m[k] ??= { files: 0, bytes: 0, sloc: 0 }); v.files += 1; v.bytes += r.bytes; v.sloc += r.sloc; return m;
}, {});
const summary = { commit: head, code_files: records.length, tracked_files: tree.length, by_language: sum((r) => (/tsx?$/.test(r.extension) ? 'ts' : 'js')),
  by_category: sum('category'), js_by_category: Object.fromEntries(Object.entries(sum((r) => (/jsx?$/.test(r.extension) ? r.category : '_ts'))).filter(([k]) => k !== '_ts')),
  by_audit_status: sum('audit_status'), by_recommendation: sum('recommendation'), by_status_and_category: sum((r) => `${r.category}/${r.audit_status}`),
  hotspots: records.filter((r) => r.complexity_findings.length).sort((a, b) => b.complexity_findings.length - a.complexity_findings.length || b.sloc - a.sloc).slice(0, 30)
    .map((r) => ({ path: r.path, sloc: r.sloc, findings: r.complexity_findings.length, unledgered: r.complexity_findings.filter((x) => !x.ledgered).length, max: Math.max(...r.complexity_findings.map((x) => x.measure ?? 0)) })),
  no_static_ref: records.filter((r) => r.evidence_refs.includes('no-static-ref')).map((r) => r.path) };
writeFileSync(path.join(outDir, 'SUMMARY.json'), `${JSON.stringify(summary, null, 1)}\n`);
console.log(JSON.stringify({ ...summary, hotspots: summary.hotspots.slice(0, 30), by_status_and_category: undefined }, null, 0));
if (!existsSync(path.join(outDir, 'SUMMARY.json'))) process.exitCode = 1;
