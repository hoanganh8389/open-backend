// Fail-before probes: plant known defects in a throwaway repo and see which the T09 scanner catches.
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const [core, platform] = process.argv.slice(2);
const cq = await import(pathToFileURL(path.join(platform, 'tools/code-quality-check.mjs')).href);
const policy = JSON.parse(readFileSync(path.join(core, 'bizcity.code-quality.json'), 'utf8'));
const dir = mkdtempSync(path.join(tmpdir(), 'lean-probe-'));
const put = (rel, text) => { mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true }); writeFileSync(path.join(dir, rel), text); };
const body = (n) => `export function ${n}(rows, limit) {\n  const out = [];\n  let total = 0;\n  for (const row of rows) {\n    const price = Number(row.price ?? 0);\n    const qty = Number(row.qty ?? 0);\n    const line = price * qty;\n    total += line;\n    out.push({ id: row.id, price, qty, line, running: total, over: total > limit });\n  }\n  return { rows: out, total, count: out.length, limit };\n}\n`;
const complex = `export function ratingMjs(a) {\n${Array.from({ length: 14 }, (_, i) => `  if (a === ${i}) return ${i + 1};`).join('\n')}\n  return 0;\n}\n`;
const S = 'packages/p/src';
for (const [a, b] of [['js-a.mjs', 'js-b.mjs'], ['ts-a.ts', 'ts-b.ts'], ['x-js.mjs', 'x-ts.ts'], ['c-a.cjs', 'c-b.cjs'], ['j-a.jsx', 'j-b.jsx']]) {
  const name = `sum_${a.slice(0, 2).replace(/\W/g, '')}`;
  put(`${S}/${a}`, body(name)); put(`${S}/${b}`, body(name));
}
put(`${S}/cyc-a.mjs`, `import { b } from './cyc-b.mjs';\nexport const a = () => b();\n`);
put(`${S}/cyc-b.mjs`, `import { a } from './cyc-a.mjs';\nexport const b = () => a();\n`);
put(`${S}/complex.mjs`, complex);
put('tools/outside-scope.mjs', complex);
put('tsconfig.base.json', readFileSync(path.join(core, 'tsconfig.base.json'), 'utf8'));
mkdirSync(path.join(dir, policy.tools_dir), { recursive: true });
const link = path.join(dir, policy.tools_dir, 'node_modules');
symlinkSync(path.join(core, policy.tools_dir, 'node_modules'), link, 'junction');
try {
  for (const [label, formats] of [['current policy', policy.analyzers.jscpd.formats], ['with javascript,jsx added', ['typescript', 'tsx', 'javascript', 'jsx']]]) {
    const p = structuredClone(policy); p.analyzers.jscpd.formats = formats;
    const r = await cq.scan(dir, p);
    console.log(`\n== ${label}: ${r.analyzers.map((a) => `${a.name}=${a.status}(${a.files ?? '-'})`).join(' ')}`);
    for (const f of r.findings) console.log('  ', f.rule, f.rule === 'jscpd:clone' ? f.anchor.split(' #')[0] : f.path);
  }
} finally { unlinkSync(link); rmSync(dir, { recursive: true, force: true }); }
