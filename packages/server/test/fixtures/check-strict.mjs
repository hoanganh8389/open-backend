// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2027-01-02 11:00 PM Johnny Chu - Chu Hoàng Anh] OB-L2 L-414 — what a strict `check` (lean05-probe, `strict: true`) refuses: the owner login, the marker write
//   (when one was asked), the notes list or readiness did not succeed. Pure; the probe turns a non-empty list into ok: false (CHECK_FAILED).

/** Problems of one check result `res` for the probe argument `arg`; [] = every step succeeded. */
export function strictCheckProblems(res, arg) {
  const bad = [];
  if (res.ownerLogin !== 200) bad.push(`owner login answered ${res.ownerLogin ?? 'nothing'}${res.ownerLoginCode ? ` (${res.ownerLoginCode})` : ''}`);
  if (arg.write !== undefined && !(res.write >= 200 && res.write < 300)) bad.push(`marker write "${arg.write}" ${res.write === undefined ? 'not done' : `answered ${res.write}`}`);
  if (res.list !== 200) bad.push(`notes list answered ${res.list ?? 'nothing'}${res.listCode ? ` (${res.listCode})` : ''}`);
  if (res.ready !== true) bad.push('not ready (readiness did not pass)');
  return bad;
}
