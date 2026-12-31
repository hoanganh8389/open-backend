-- [2026-12-31 04:15 PM Johnny Chu - Chu Hoàng Anh] OB-L4 ORG-UNITS — the org unit a note belongs to (modules/hello/module.mjs: unit, access.place.orgUnit).
-- A new file, not an edit of 0101: an installed app has already applied 0101. '' = no unit (only people with the right over the whole tenant see such a note
-- when the right comes from a scoped role). The id is an org-unit id of the unit tree (catalog.org-unit, ULID text); the core does not check it exists:
-- an unknown id places the note nowhere, so only tenant-wide holders see it.
ALTER TABLE hello_note ADD COLUMN IF NOT EXISTS unit text NOT NULL DEFAULT '';
ALTER TABLE hello_note DROP CONSTRAINT IF EXISTS hello_note_unit_shape;
ALTER TABLE hello_note ADD CONSTRAINT hello_note_unit_shape CHECK (unit ~ '^[A-Za-z0-9_-]{0,64}$');
CREATE INDEX IF NOT EXISTS hello_note_unit_idx ON hello_note (tenant_id, unit);
