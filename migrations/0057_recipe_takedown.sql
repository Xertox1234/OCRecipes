-- Taking down a reported recipe (docs/superpowers/specs/2026-12-22-recipe-takedown-design.md).
--   community_recipes.taken_down_at: when we stopped sharing a reported recipe.
--     While set, its author can't share it again. NULL for every other recipe.
--   community_recipes.shared_when_taken_down: whether it was shared at that
--     moment, so putting it back never shares one its author kept private. NULL
--     unless taken_down_at is set.
--   recipe_reports.alerted_at: when an email to us covered the report. NULL
--     means no email yet, so the hourly summary picks it up.
--
-- ORDERING — APPLY TO PROD BEFORE THE PR THAT SHIPS THIS FILE MERGES. Purely
-- additive and idempotent; the old server never reads these columns. The new
-- server reads both community_recipes columns with every full recipe row.
-- (Follows 0056, the recipe reports table.)
--
-- Apply with:  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f migrations/0057_recipe_takedown.sql
--
-- Verify (paste the output; expect "3"):
--   psql "$DATABASE_URL" -Atc "SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND is_nullable = 'YES' AND (table_name, column_name) IN (('community_recipes', 'taken_down_at'), ('community_recipes', 'shared_when_taken_down'), ('recipe_reports', 'alerted_at'));"

BEGIN;

ALTER TABLE community_recipes ADD COLUMN IF NOT EXISTS taken_down_at timestamptz;

ALTER TABLE community_recipes ADD COLUMN IF NOT EXISTS shared_when_taken_down boolean;

ALTER TABLE recipe_reports ADD COLUMN IF NOT EXISTS alerted_at timestamptz;

COMMIT;
