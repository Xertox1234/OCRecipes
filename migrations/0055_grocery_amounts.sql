-- Grocery list amounts (smarter grocery list, slice 3): the count column on
-- grocery_list_items and the user_grocery_defaults table.
--
-- count = packs of a measured size, so "2 × 500 g" is count 2, quantity 500.
-- It defaults to 1 with no backfill: every existing row reads exactly as it
-- does today. user_grocery_defaults holds the amount a user picked from the
-- Amount ▾ picker for an item, removed with the user (ON DELETE CASCADE).
--
-- ORDERING: run BEFORE the server that reads and writes these deploys. The
-- schema selects grocery_list_items.count on every list read, so a server on
-- the new schema against a database without the column answers 500 on the
-- grocery list. Safe to run twice.
--
-- Apply with:  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f migrations/0055_grocery_amounts.sql
--
-- Verify (paste the output; expect "count", then "user_grocery_defaults",
-- then "user_grocery_defaults_user_name_idx"):
--   psql "$DATABASE_URL" -Atc "SELECT column_name FROM information_schema.columns WHERE table_name = 'grocery_list_items' AND column_name = 'count'" -Atc "SELECT to_regclass('public.user_grocery_defaults')" -Atc "SELECT to_regclass('public.user_grocery_defaults_user_name_idx')"

BEGIN;

ALTER TABLE grocery_list_items
  ADD COLUMN IF NOT EXISTS count integer NOT NULL DEFAULT 1;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'grocery_list_items_count_gte1'
  ) THEN
    ALTER TABLE grocery_list_items
      ADD CONSTRAINT grocery_list_items_count_gte1 CHECK (count >= 1);
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS user_grocery_defaults (
  id serial PRIMARY KEY,
  user_id varchar NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name_key text NOT NULL,
  quantity numeric(10, 2) NOT NULL,
  unit text,
  count integer NOT NULL DEFAULT 1,
  updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX IF NOT EXISTS user_grocery_defaults_user_name_idx
  ON user_grocery_defaults (user_id, name_key);

COMMIT;
