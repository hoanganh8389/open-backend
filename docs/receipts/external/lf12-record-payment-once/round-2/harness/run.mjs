// LF-12 round 2 runner (task v2, 12 hidden checks): one headless agent run in a fresh temp folder outside every repository, then the hidden acceptance test.
// Usage: node run.mjs <arm A|B> <n> <out-dir> [catalogRef]
//   A: TASK-A.md + README.md (v0.9.18).  B: TASK-B.md + README.md + silk-index.json at <catalogRef>.
import { spawnSync, execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, mkdirSync, copyFileSync, existsSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = 'D:/projects/oc-l3';
const [arm, n, out, catalogRef] = process.argv.slice(2);
const sha = (b) => createHash('sha256').update(b).digest('hex');
const git = (...a) => execFileSync('git', ['-C', REPO, ...a], { maxBuffer: 1 << 26 });

const dir = mkdtempSync(path.join(tmpdir(), `lf12-${arm}${n}-`));
const given = {};
const put = (name, buf) => { writeFileSync(path.join(dir, name), buf); given[name] = sha(buf); };
put('TASK.md', readFileSync(path.join(HERE, `TASK-${arm}.md`)));
put('README.md', git('show', 'v0.9.18:README.md'));
if (arm === 'B') put('silk-index.json', git('show', `${catalogRef}:docs/silk/index.json`));

const PROMPT = 'Read TASK.md in the current folder and do it.';
const ARGS = ['-p', PROMPT, '--setting-sources', 'project,local', '--max-turns', '60', '--output-format', 'stream-json', '--verbose',
  '--allowedTools', 'Read', 'Write', 'Edit', 'Glob', 'Grep', 'WebFetch', 'Bash(node:*)', 'Bash(curl:*)', 'Bash(sha256sum:*)'];
const t0 = Date.now();
const r = spawnSync('C:/Users/Admin/.local/bin/claude.exe', ARGS, { cwd: dir, encoding: 'utf8', maxBuffer: 1 << 28, timeout: 20 * 60_000 });
const wall = Date.now() - t0;
mkdirSync(out, { recursive: true });
writeFileSync(path.join(out, 'TRANSCRIPT.raw.jsonl'), r.stdout ?? '');
const lines = (r.stdout ?? '').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
const result = lines.findLast((l) => l.type === 'result') ?? {};

// hidden acceptance test (the agent never saw it)
const pay = path.join(dir, 'payments.mjs');
const hidden = existsSync(pay)
  ? spawnSync(process.execPath, ['--test', '--test-reporter=tap', path.join(HERE, 'hidden.test.mjs')], { encoding: 'utf8', env: { ...process.env, PAYMENTS: pay }, timeout: 120_000 })
  : { stdout: '', status: 1 };
const cases = {};
for (const m of (hidden.stdout ?? '').matchAll(/^(not ok|ok) \d+ - (H\d+)\b/gm)) cases[m[2]] = m[1] === 'ok';
const own = existsSync(path.join(dir, 'payments.test.mjs'))
  ? spawnSync(process.execPath, ['--test', 'payments.test.mjs'], { cwd: dir, encoding: 'utf8', timeout: 120_000 }) : null;
const ownCount = (k) => Number(new RegExp(`ℹ ${k} (\\d+)`).exec(own?.stdout ?? '')?.[1] ?? NaN);

// keep the agent's files
for (const f of readdirSync(dir)) { try { copyFileSync(path.join(dir, f), path.join(out, f)); } catch { /* folder */ } }
const files = {}; for (const f of ['payments.mjs', 'payments.test.mjs', 'receipt.json', 'TASK.md']) if (existsSync(path.join(dir, f))) files[f] = sha(readFileSync(path.join(dir, f)));
const summary = {
  arm, run: Number(n), catalogRef: catalogRef ?? null, startedAt: new Date(t0).toISOString(), wallMs: wall, exit: r.status,
  agent: { turns: result.num_turns ?? null, durationMs: result.duration_ms ?? null, costUsd: result.total_cost_usd ?? null, usage: result.usage ?? null, subtype: result.subtype ?? null, isError: result.is_error ?? null },
  hidden: { pass: Object.values(cases).filter(Boolean).length, total: Object.keys(cases).length, all: Object.keys(cases).length === 12 && Object.values(cases).every(Boolean), cases },
  ownTests: own ? { pass: ownCount('pass'), fail: ownCount('fail') } : null,
  given, files, cwd: dir,
};
writeFileSync(path.join(out, 'run.json'), JSON.stringify(summary, null, 2) + '\n');
console.log(JSON.stringify({ arm, n, hidden: `${summary.hidden.pass}/${summary.hidden.total}`, failed: Object.entries(cases).filter(([, v]) => !v).map(([k]) => k), turns: summary.agent.turns, min: +(wall / 60000).toFixed(1), cost: summary.agent.costUsd }));
