// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-29 11:47 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB15-R2-P — the phase split of one 1 GB restore: each pg_restore --verbose line goes to the right phase,
//   the phases add up to the restore time, and the committed record is consistent (baseline present, rows match the seed, the under-5-min list matches the runs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { phaseOf, phaseTimes, phasesEvidence, validatePhases, VARIANTS } from './ob15-restore-phases.mjs';

test('phaseOf sorts pg_restore --verbose lines into schema / data / index / constraint', () => {
  assert.equal(phaseOf('pg_restore: processing data for table "public.business_documents"'), 'data');
  assert.equal(phaseOf('pg_restore: creating INDEX "public.business_documents_tenant_idx"'), 'index');
  assert.equal(phaseOf('pg_restore: creating CONSTRAINT "public.business_documents pkey"'), 'constraint');
  assert.equal(phaseOf('pg_restore: creating FK CONSTRAINT "public.document_versions fk"'), 'constraint');
  assert.equal(phaseOf('pg_restore: creating TABLE "public.tenants"'), 'schema');
  assert.equal(phaseOf('pg_restore: connecting to database for restore'), null);
});

test('phaseTimes: each item lasts until the next line; the phases add up to the whole restore', () => {
  const lines = [
    { t: 10, line: 'pg_restore: creating TABLE "public.a"' },
    { t: 20, line: 'pg_restore: processing data for table "public.a"' },
    { t: 120, line: 'pg_restore: creating INDEX "public.a_idx"' },
    { t: 150, line: 'pg_restore: creating CONSTRAINT "public.a pkey"' },
  ];
  const r = phaseTimes(lines, 160, 0);
  assert.deepEqual(r.phases, { schema: 10, data: 100, index: 30, constraint: 10, other: 10 });
  assert.equal(Object.values(r.phases).reduce((a, b) => a + b, 0), 160);
  assert.equal(r.top[0].phase, 'data');
});

test('every variant is measured alone against the baseline; the export format is never a variable', () => {
  assert.equal(VARIANTS[0].name, 'baseline');
  for (const v of VARIANTS) assert.ok(!v.flags.some((f) => /--format|-F/.test(f)), v.name);
});

test('the committed 1 GB phases record is consistent', { skip: !existsSync(phasesEvidence(1024)) && 'no record yet' }, () => {
  const ev = JSON.parse(readFileSync(phasesEvidence(1024), 'utf8'));
  assert.deepEqual(validatePhases(ev, 1024), []);
  assert.equal(ev.preconditions?.dedicatedPg, true, 'measured on its own container');
  const broken = structuredClone(ev); broken.runs[0].restoreMs += 10_000;
  assert.ok(validatePhases(broken, 1024).some((x) => /phases add up/.test(x)), 'a changed time is caught');
});
