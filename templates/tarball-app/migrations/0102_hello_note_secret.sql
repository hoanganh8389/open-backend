-- [2026-12-31 02:28 AM Johnny Chu - Chu Hoàng Anh] OB-L1 J05 secret — protected field of the sample collection hello.note (modules/hello/module.mjs: secret, sensitive: true).
-- A new file, not an edit of 0101: an installed app has already applied 0101. The core masks the value for callers without documents:write; the column itself is plain text.
ALTER TABLE hello_note ADD COLUMN IF NOT EXISTS secret text NOT NULL DEFAULT '';
ALTER TABLE hello_note DROP CONSTRAINT IF EXISTS hello_note_secret_len;
ALTER TABLE hello_note ADD CONSTRAINT hello_note_secret_len CHECK (length(secret) <= 500);
