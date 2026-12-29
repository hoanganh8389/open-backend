// [2026-12-29 10:36 PM Johnny Chu - Chu Hoàng Anh] LF-09 (OB-L1) — bản nháp migration ghi một dòng chú thích về quyền của vai runtime cho mỗi bảng mới; dòng đó không đổi câu SQL nào
// Không cần CSDL: diffEntity / renderMigrationDraft là hàm thuần.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const { defineEntity, field } = await import('../dist/entity/entity.js');
const D = await import('../dist/entity/migration-draft.js');

const mk = (key, table) => defineEntity({
  key, label: key, class: 'record', storage: { table }, lifecycle: 'archive',
  permissions: { read: 'documents:read', write: 'documents:write' },
  fields: { title: field.text('Title', { max: 80 }), note: field.text('Note', { optional: true }) },
});
const A = mk('lf9g.mot', 'lf9g_mot');
const B = mk('lf9g.hai', 'lf9g_hai');
const NOTE = /^-- note: runtime role: no GRANT in this file\b.*APP_RUNTIME_ROLE.*SELECT, INSERT, UPDATE, DELETE.*default privileges.*no TRUNCATE/;

/** Câu SQL thật của bản nháp: bỏ dòng chú thích và dòng trống, ghép lại theo dòng. */
const sqlOf = (text) => text.split('\n').filter((l) => l.trim() && !l.trimStart().startsWith('--')).join('\n');
/** Câu SQL mong đợi: các statements của diff, cũng bỏ dòng chú thích. */
const sqlOfDiffs = (diffs) => sqlOf(diffs.flatMap((d) => d.statements).join('\n'));

test('mỗi bảng mới có đúng một dòng chú thích quyền của vai runtime, ngay dưới tiêu đề bảng', () => {
  const diffs = [D.diffEntity(A, undefined), D.diffEntity(B, undefined)];
  const text = D.renderMigrationDraft(diffs, { generatedAt: 'T' });
  const lines = text.split('\n');
  const hits = lines.map((l, i) => [l, i]).filter(([l]) => NOTE.test(l));
  assert.equal(hits.length, 2, `một dòng cho mỗi bảng mới:\n${text}`);
  for (const [t, [, i]] of [['lf9g_mot', hits[0]], ['lf9g_hai', hits[1]]]) {
    assert.match(lines[i - 1], new RegExp(`^-- lf9g\\.\\w+ → ${t} \\(new table\\)$`), 'dòng chú thích nằm trong khối của đúng bảng');
  }
});

test('dòng chú thích không đổi câu SQL: tách bản nháp ra câu lệnh thì giống hệt khi không có chú thích', () => {
  const diffs = [D.diffEntity(A, undefined), D.diffEntity(B, undefined)];
  const text = D.renderMigrationDraft(diffs, { generatedAt: 'T' });
  const bare = D.renderMigrationDraft(diffs.map((d) => ({ ...d, notes: [] })), { generatedAt: 'T' });
  assert.equal(sqlOf(text), sqlOf(bare), 'bỏ chú thích ⇒ cùng SQL');
  assert.equal(sqlOf(text), sqlOfDiffs(diffs), 'SQL của tệp = đúng các statements của diff');
  assert.doesNotMatch(sqlOf(text), /\bGRANT\b|\bREVOKE\b|DEFAULT PRIVILEGES/i, 'bản nháp không viết câu cấp quyền');
  assert.equal(diffs.flatMap((d) => d.statements).filter((s) => /^--/.test(s)).length, 0, 'chú thích không vào statements');
  // mỗi câu còn nguyên dấu ; cuối — chú thích không xen vào giữa một câu lệnh
  for (const s of sqlOf(text).split(/;\s*\n/)) assert.ok(s.trim().length > 0);
});

test('bảng đã có (diff trên bảng sống) không mang dòng này: quyền đã có từ trước', () => {
  const live = {
    columns: new Map(['id', 'tenant_id', 'title', 'archived_at', 'created_by', 'created_at', 'updated_at'].map((n) => [n, { name: n, dataType: n === 'title' ? 'text' : 'bigint', nullable: false, default: null, precision: null, scale: null }])),
    indexes: new Set(), rls: true, forceRls: true, tenantPolicy: true,
  };
  const d = D.diffEntity(A, live);
  assert.ok(d.statements.some((s) => /ADD COLUMN IF NOT EXISTS note\b/.test(s)), 'có thay đổi để vẽ tệp');
  const text = D.renderMigrationDraft([d], { generatedAt: 'T' });
  assert.equal(text.split('\n').filter((l) => NOTE.test(l)).length, 0, text);
});
