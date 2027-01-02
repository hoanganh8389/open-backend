#!/usr/bin/env node
// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-07 10:10 PM Johnny Chu - Chu Hoàng Anh] UAR-AT-33 — `opensilk release check`: kiểm một thư mục phát hành (sau dong-goi) hoặc bộ tệp tải từ GitHub Release.
//   Dùng: node tools/kiem-ban-phat-hanh.mjs <thư mục> [--json]   ⇒ thoát 0 = đạt, 1 = có lỗi (liệt kê), 2 = dùng sai.
//   Kiểm (tools/ban-phat-hanh.mjs › checkRelease): manifest + SHA256SUMS + sha256 / integrity từng tệp, package.json trong tgz (tên, phiên bản, không workspace:,
//   không điều kiện development, @bizcity/* trỏ tệp cùng bản), SBOM đủ gói + phụ thuộc chạy thật.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkRelease } from './ban-phat-hanh.mjs';
import { RELEASE_PACKAGES } from '../packages/cli/src/release-check.mjs';
import { NAMESPACE, SIGNATURE, signatureProblem, verifyReleaseSignature } from '../packages/cli/src/release-signature.mjs';
import { existsSync, readFileSync } from 'node:fs';
import { newCoreMigrations, readReceipt, receiptProblem } from '../packages/cli/src/release-migration-receipt.mjs';
// [2027-01-01 05:58 PM Johnny Chu - Chu Hoàng Anh] OB-L1 L-394 — README quick-start URLs must pin the version being released
import { quickstartPinProblems } from './ghim-quickstart.mjs';
import { reviewStatus } from './backend-maturity.mjs';
// [2027-01-01 09:58 PM Johnny Chu - Chu Hoàng Anh] OB-L1 L-423 — the full suite at the release check: the G19 candidate-suite@1 receipt is the one source
import { candidateStatus } from './candidate-receipt.mjs';

/**
 * Problem of the G19 receipt for a release cut from `commit` (null = fine). Owner 2027-01-01: every test file runs at the release check, and every skip
 * blocks, reason or not. `rec` = the parsed receipt, or null when there is none. Pure.
 */
export function g19Problem(rec, commit, where) {
  const make = `node tools/candidate-receipt.mjs --commit ${commit}`;
  if (!rec) return `G19: no candidate-suite receipt (${where}) — the full suite has not run on ${commit.slice(0, 12)}: ${make}`;
  const st = candidateStatus(rec, commit);
  if (st.status !== 'PASS') return `G19 ${st.status}: ${st.why} — ${make}`;
  const skipped = (rec.suite?.files ?? []).filter((x) => x.skipped > 0);
  if (skipped.length) return `G19: ${skipped.reduce((n, x) => n + x.skipped, 0)} skip(s) on ${commit.slice(0, 12)} block the release (reason or not): ${skipped.slice(0, 3).map((x) => `${x.file} (${x.skipped})`).join(', ')}`;
  return null;
}

// [2026-12-16 12:30 AM Johnny Chu - Chu Hoàng Anh] PHASE-009 UIU-02b — danh sách gói phát hành sống ở packages/cli/src/release-check.mjs (một nơi), xuất lại cho chỗ gọi cũ
export { RELEASE_PACKAGES };

// [2027-01-01 10:48 PM Johnny Chu - Chu Hoàng Anh] OB-L5 ONE-SILK-GATE 5b — this is the last local step before `gh release create` (how v0.9.19 shipped): a version after
//   LAST_UNREVIEWED needs a final candidate-review@1 of the release commit that passes every area (trust · uar · t09 · silk), read by the same reviewStatus as the board.
//   Before signing (--chua-ky) a missing review is a note with the command; a review that is there but wrong is an error. Maintainer path only: the user-facing
//   `opensilk release check` (packages/cli/src/release-check.mjs) does not read reviews.
// [2027-01-02 07:23 PM Johnny Chu - Chu Hoàng Anh] OB-L5 5c — rule and runbook: docs/phases/PHASE-009-UNIVERSAL-INHERITANCE-UPGRADE/56-SILK-COMPLETION-GATE.md §8
export const LAST_UNREVIEWED = '0.9.19';
const vcmp = (a, b) => { const n = (v) => String(v).split('-')[0].split('.').map((x) => Number(x) || 0); const [x, y] = [n(a), n(b)]; for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i]; return 0; };
/** { error: string|null, note: string }. rec = the final review file of the commit (null: none), draft = only a draft exists. Pure. */
export function reviewProblem({ version, commit, rec, draft, beforeSigning }) {
  if (!version || vcmp(version, LAST_UNREVIEWED) <= 0) return { error: null, note: `candidate review not gated for ${version ?? '?'} (gated after ${LAST_UNREVIEWED})` };
  const cmd = `node tools/candidate-review.mjs --commit ${commit ?? '<release commit>'} --since v${LAST_UNREVIEWED} --silk-prs <gh pr list --state merged --limit 1000 --json number,title,body,author,headRefName,baseRefName,mergeCommit> --reviewer <owner|"lane R"> --app …`;
  if (!rec) {
    const why = draft ? 'only a draft review (a draft is not a review)' : 'no candidate review';
    if (beforeSigning) return { error: null, note: `candidate review CHƯA CÓ (${why}) — before release: ${cmd}` };
    return { error: `${why} of ${String(commit ?? '?').slice(0, 12)} — ${cmd}`, note: '' };
  }
  const s = reviewStatus(rec, commit);
  if (s.status === 'PASS') return { error: null, note: `candidate review PASS — ${s.why}` };
  return { error: `candidate review ${s.status}: ${s.why} — ${cmd}`, note: '' };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const dir = args.find((a, i) => !a.startsWith('--') && !['--repo', '--bien-nhan', '--g19'].includes(args[i - 1])); // [2027-01-01 05:58 PM Johnny Chu - Chu Hoàng Anh] OB-L1 L-394 — a flag's value is not the folder
  if (!dir) { console.error('Dùng: node tools/kiem-ban-phat-hanh.mjs <thư mục phát hành> [--json] [--chua-ky] [--chua-mig] [--bien-nhan <migration-app-receipt.json>] [--repo <checkout>] [--g19 <candidate receipt>] [--chua-g19]'); process.exit(2); }
  const errs = checkRelease(path.resolve(dir), { expect: RELEASE_PACKAGES });
  // [2026-12-16 03:07 PM Johnny Chu - Chu Hoàng Anh] PHASE-009 UIU-01b — chữ ký người phát hành; --chua-ky: kiểm trước khi chủ ký (thiếu chữ ký không tính lỗi, nhưng in lệnh ký)
  let version = null; try { version = JSON.parse(readFileSync(path.join(path.resolve(dir), 'release-manifest.json'), 'utf8')).version; } catch { /* checkRelease đã báo */ }
  // [2026-12-22 09:50 PM Johnny Chu - Chu Hoàng Anh] BIEN-NHAN-MIG (L-236) — bộ có migration lõi mới ⇒ đòi biên nhận migration app ĐẠT khớp sha256 từng gói
  let manifest = null; try { manifest = JSON.parse(readFileSync(path.join(path.resolve(dir), 'release-manifest.json'), 'utf8')); } catch { /* checkRelease đã báo */ }
  let migWord = '';
  const fresh = manifest ? newCoreMigrations(path.resolve(dir), manifest) : [];
  if (fresh.length) {
    const bi = args.indexOf('--bien-nhan');
    const r = readReceipt(path.resolve(dir), bi > 0 ? args[bi + 1] : undefined);
    // [2026-12-22 09:52 PM Johnny Chu - Chu Hoàng Anh] BIEN-NHAN-MIG — --chua-mig: kiểm trước khi chạy cổng migration app (thiếu biên nhận không tính lỗi, in lệnh); biên nhận có mà sai vẫn là lỗi
    const beforeMig = args.includes('--chua-mig') && !r.receipt && !r.error;
    const bad = beforeMig ? null : r.error ?? receiptProblem(manifest, fresh, r.receipt, path.basename(r.path));
    if (bad) errs.push(bad);
    migWord = beforeMig ? ', biên nhận migration app CHƯA CÓ (--chua-mig)' : ', biên nhận migration app';
    if (beforeMig) console.error(`chưa có biên nhận migration app (migration lõi mới: ${fresh.join(', ')}) — trước khi phát hành:\n  TEST_DATABASE_URL=… node tools/migration-app-tren-ung-vien.mjs --tgz ${dir}`);
  }
  // [2027-01-01 05:58 PM Johnny Chu - Chu Hoàng Anh] OB-L1 L-394 — v0.9.19 shipped with every README quick start on v0.9.18: the repo the release is cut from
  //   (default: the checkout holding this tool; --repo <dir> for another) must pin this version in every quick-start file. A repo at another version
  //   (checking an older release from a newer tree) is not compared, and the note says so: not a pass.
  const ri = args.indexOf('--repo');
  const repo = ri > 0 ? path.resolve(args[ri + 1]) : path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
  let repoVer = null; try { repoVer = JSON.parse(readFileSync(path.join(repo, 'packages', 'cli', 'package.json'), 'utf8')).version; } catch { /* reported below */ }
  if (version && repoVer === version) errs.push(...quickstartPinProblems(repo, version));
  else if (version) console.error(`README quick start not checked: the repo is at ${repoVer ?? 'an unknown version'}, the release is ${version} — run from the release commit, or pass --repo <checkout of it>`);
  // [2027-01-01 09:58 PM Johnny Chu - Chu Hoàng Anh] OB-L1 L-423 — G19: the full suite passed on the commit the release was cut from, with no skip.
  //   --g19 <file>, default docs/receipts/candidate/<sha12>.json of the repo; --chua-g19 = before the suite run (a missing receipt is not an error; one given is checked).
  const commit = manifest?.source?.commit;
  if (commit) {
    const gi = args.indexOf('--g19');
    const gPath = gi > 0 ? path.resolve(args[gi + 1]) : path.join(repo, 'docs', 'receipts', 'candidate', `${commit.slice(0, 12)}.json`);
    let rec = null, readErr = null;
    if (existsSync(gPath)) { try { rec = JSON.parse(readFileSync(gPath, 'utf8')); } catch (e) { readErr = `G19: receipt ${gPath} unreadable: ${e.message}`; } }
    if (!rec && !readErr && args.includes('--chua-g19')) console.error(`chưa có biên nhận G19 (bộ test đầy đủ) cho ${commit.slice(0, 12)} — trước khi phát hành:\n  node tools/candidate-receipt.mjs --commit ${commit}`);
    else { const p = readErr ?? g19Problem(rec, commit, gPath); if (p) errs.push(p); }
  }
  const sig = verifyReleaseSignature(path.resolve(dir), { version });
  const beforeSigning = args.includes('--chua-ky') && sig.state === 'UNSIGNED';
  // [2027-01-01 10:48 PM Johnny Chu - Chu Hoàng Anh] OB-L5 ONE-SILK-GATE 5b — the review of the release commit, in the repo the release is cut from
  // [2027-01-02 12:45 PM Johnny Chu - Chu Hoàng Anh] OB-L5 5b merge with L-423 — reuses the manifest commit read for G19 above
  const rdir = path.join(repo, 'docs', 'receipts', 'candidate'); const k = commit ? commit.slice(0, 12) : '';
  let reviewRec = null; try { reviewRec = commit && existsSync(path.join(rdir, `${k}.review.json`)) ? JSON.parse(readFileSync(path.join(rdir, `${k}.review.json`), 'utf8')) : null; } catch { reviewRec = { schema: 'unreadable' }; }
  const rv = reviewProblem({ version, commit: commit ?? null, rec: reviewRec, draft: Boolean(commit) && existsSync(path.join(rdir, `${k}.review.draft.json`)), beforeSigning });
  if (rv.error) errs.push(rv.error);
  if (rv.note) console.error(rv.note);
  const bad = beforeSigning ? null : signatureProblem(sig);
  if (bad) errs.push(bad);
  if (beforeSigning) console.error(`chưa ký (${version}) — chủ dự án ký rồi kiểm lại không có --chua-ky:\n  ssh-keygen -Y sign -f <khoá bí mật> -n ${NAMESPACE} ${path.join(dir, 'release-manifest.json')}   # tạo ${SIGNATURE}`);
  if (args.includes('--json')) console.log(JSON.stringify({ ok: errs.length === 0, errors: errs, signature: sig }));
  else console.log(errs.length ? `kiem-ban-phat-hanh: ${errs.length} lỗi — KHÔNG ĐẠT\n${errs.map((e) => `  ✗ ${e}`).join('\n')}` : `kiem-ban-phat-hanh: manifest, SHA256SUMS, SBOM, package.json trong tgz${migWord} — ĐẠT · chữ ký ${sig.state}${sig.state === 'VERIFIED' ? ` (${sig.signer})` : ''}`);
  process.exit(errs.length ? 1 : 0);
}
