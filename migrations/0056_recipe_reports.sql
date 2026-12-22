-- Reports on shared recipes: the app stores ask for an in-app way to report
-- content other people post. A row holds the recipe's id, a reason from a fixed
-- list and who reported. Both foreign keys cascade, so a report goes when its
-- recipe or the reporter's account goes.
--
-- ORDERING — APPLY TO PROD BEFORE THE PR THAT SHIPS THIS FILE MERGES. Purely
-- additive and idempotent; the old server never reads this table. The new
-- server reads it on every data export.
-- (Follows 0055, the grocery amounts.)
--
-- Apply with:  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f migrations/0056_recipe_reports.sql
--
-- Verify (paste the output; expect "true|1|2"):
--   psql "$DATABASE_URL" -Atc "SELECT (to_regclass('public.recipe_reports') IS NOT NULL) || '|' || (SELECT count(*) FROM pg_constraint WHERE conname = 'recipe_reports_reason_check') || '|' || (SELECT count(*) FROM pg_indexes WHERE tablename = 'recipe_reports' AND indexname IN ('recipe_reports_user_recipe_idx', 'recipe_reports_recipe_idx'));"

BEGIN;

CREATE TABLE IF NOT EXISTS recipe_reports (
  id serial PRIMARY KEY,
  user_id varchar NOT NULL CONSTRAINT recipe_reports_user_id_users_id_fk REFERENCES users(id) ON DELETE CASCADE,
  recipe_id integer NOT NULL CONSTRAINT recipe_reports_recipe_id_community_recipes_id_fk REFERENCES community_recipes(id) ON DELETE CASCADE,
  reason text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT recipe_reports_reason_check CHECK (reason IN ('unsafe', 'inaccurate', 'offensive', 'copied', 'other'))
);

CREATE UNIQUE INDEX IF NOT EXISTS recipe_reports_user_recipe_idx
  ON recipe_reports (user_id, recipe_id);

CREATE INDEX IF NOT EXISTS recipe_reports_recipe_idx
  ON recipe_reports (recipe_id);

COMMIT;
