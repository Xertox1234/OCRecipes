-- scanned_items.idempotency_key and its unique index (found 2026-12-05).
-- The schema has declared both since 2026-06-12 (commit 62cd55822), but no
-- migration file created them: local databases got them through `db:push`,
-- the production database never did. Every insert into scanned_items names
-- the column, so on production each one failed with 42703 ("column
-- idempotency_key of relation scanned_items does not exist"): a Coach food
-- card's Save answered 500.
--
-- ORDERING — none: the server already writes the column. Safe to run twice.
-- The column is nullable with no default, so existing rows are untouched and
-- the partial unique index covers no existing row.
--
-- Apply with:  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f migrations/0054_scanned_items_idempotency_key.sql
--
-- Verify (paste the output; expect the column name, then the index name):
--   psql "$DATABASE_URL" -Atc "SELECT column_name FROM information_schema.columns WHERE table_name = 'scanned_items' AND column_name = 'idempotency_key'" -Atc "SELECT to_regclass('public.scanned_items_idempotency_key_idx')"

BEGIN;

ALTER TABLE scanned_items
  ADD COLUMN IF NOT EXISTS idempotency_key text;

CREATE UNIQUE INDEX IF NOT EXISTS scanned_items_idempotency_key_idx
  ON scanned_items (user_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

COMMIT;
