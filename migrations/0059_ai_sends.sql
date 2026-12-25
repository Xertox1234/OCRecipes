-- The log of what was sent to AI companies (owner ruling 2026-12-25): one row
-- per event, such as a Coach question. It names kinds of data and companies,
-- never the words, photos or figures. A row goes after 90 days or with the
-- account; when its chat message goes, it only loses the link to it.
--
-- ORDERING — APPLY TO PROD BEFORE THE PR THAT SHIPS THIS FILE MERGES: that
-- server reads the table for the data export and the daily clean-up. Purely
-- additive and idempotent; the old server never touches it.
-- (Follows 0058, the chat search's card lines.)
--
-- Apply with:  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f migrations/0059_ai_sends.sql
--
-- Verify (paste the output; expect "true|9|3"):
--   psql "$DATABASE_URL" -Atc "SELECT (to_regclass('public.ai_sends') IS NOT NULL) || '|' || (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'ai_sends') || '|' || (SELECT count(*) FROM pg_indexes WHERE tablename = 'ai_sends' AND indexname IN ('ai_sends_event_idx', 'ai_sends_user_idx', 'ai_sends_message_idx'));"

BEGIN;

CREATE TABLE IF NOT EXISTS ai_sends (
  id serial PRIMARY KEY,
  user_id varchar NOT NULL CONSTRAINT ai_sends_user_id_users_id_fk REFERENCES users(id) ON DELETE CASCADE,
  request_id text NOT NULL,
  occasion text NOT NULL,
  sent text[] NOT NULL DEFAULT '{}',
  looked_up text[] NOT NULL DEFAULT '{}',
  companies text[] NOT NULL DEFAULT '{}',
  message_id integer CONSTRAINT ai_sends_message_id_chat_messages_id_fk REFERENCES chat_messages(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX IF NOT EXISTS ai_sends_event_idx
  ON ai_sends (user_id, request_id, occasion);

CREATE INDEX IF NOT EXISTS ai_sends_user_idx
  ON ai_sends (user_id, id DESC);

CREATE INDEX IF NOT EXISTS ai_sends_message_idx
  ON ai_sends (message_id) WHERE message_id IS NOT NULL;

COMMIT;
