-- The Coach's notes about past days (Coach v2 Phase 5, step 11): one row per
-- user and day, and the user's switch for them on the profile, on by default.
-- A deleted day keeps its row without words, so it isn't written again.
--
-- ORDERING — APPLY TO PROD BEFORE THE PR THAT SHIPS THIS FILE MERGES. Drizzle
-- names every column in a profile read, so a server that knows the new column
-- fails every profile read until it exists. Purely additive and idempotent;
-- the old server never touches either.
-- (Follows 0059, the log of what was sent to AI.)
--
-- Apply with:  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f migrations/0060_chat_day_summaries.sql
--
-- Verify (paste the output; expect "true|7|1|2|boolean|NO|true"):
--   psql "$DATABASE_URL" -Atc "SELECT (to_regclass('public.chat_day_summaries') IS NOT NULL) || '|' || (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'chat_day_summaries') || '|' || (SELECT count(*) FROM pg_indexes WHERE indexname = 'chat_day_summaries_user_day_idx') || '|' || (SELECT count(*) FROM pg_constraint WHERE conname IN ('chat_day_summaries_state_check', 'chat_day_summaries_text_check')) || '|' || (SELECT data_type || '|' || is_nullable || '|' || column_default FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'user_profiles' AND column_name = 'day_notes_enabled');"

BEGIN;

ALTER TABLE user_profiles
  ADD COLUMN IF NOT EXISTS day_notes_enabled boolean NOT NULL DEFAULT true;

CREATE TABLE IF NOT EXISTS chat_day_summaries (
  id serial PRIMARY KEY,
  user_id varchar NOT NULL CONSTRAINT chat_day_summaries_user_id_users_id_fk REFERENCES users(id) ON DELETE CASCADE,
  day date NOT NULL,
  state text NOT NULL CONSTRAINT chat_day_summaries_state_check CHECK (state IN ('writing', 'ready', 'none', 'deleted')),
  text text,
  created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT chat_day_summaries_text_check CHECK ((state = 'ready') = (text IS NOT NULL))
);

CREATE UNIQUE INDEX IF NOT EXISTS chat_day_summaries_user_day_idx
  ON chat_day_summaries (user_id, day);

COMMIT;
