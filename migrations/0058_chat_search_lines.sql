-- What the Coach chat's search reads on cards (Coach v2 Phase 5): one row per
-- name a person can see on a card. A row goes when its message goes, or when
-- the save card it is on is deleted. card_row and card_option say where on that
-- card, so a search can follow what the user changed on it.
--
-- ORDERING — APPLY TO PROD BEFORE THE PR THAT WRITES THESE ROWS MERGES (the one
-- after the PR that ships this file): that server writes them with every Coach
-- reply. Purely additive and idempotent; the old server never touches it.
-- (Follows 0057, the recipe takedown.)
--
-- Apply with:  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f migrations/0058_chat_search_lines.sql
--
-- Verify (paste the output; expect "true|1|2"):
--   psql "$DATABASE_URL" -Atc "SELECT (to_regclass('public.chat_search_lines') IS NOT NULL) || '|' || (SELECT count(*) FROM pg_constraint WHERE conname = 'chat_search_lines_kind_check') || '|' || (SELECT count(*) FROM pg_indexes WHERE tablename = 'chat_search_lines' AND indexname IN ('chat_search_lines_message_idx', 'chat_search_lines_card_idx'));"

BEGIN;

CREATE TABLE IF NOT EXISTS chat_search_lines (
  id serial PRIMARY KEY,
  message_id integer NOT NULL CONSTRAINT chat_search_lines_message_id_chat_messages_id_fk REFERENCES chat_messages(id) ON DELETE CASCADE,
  card_id uuid CONSTRAINT chat_search_lines_card_id_coach_write_cards_id_fk REFERENCES coach_write_cards(id) ON DELETE CASCADE,
  card_row integer,
  card_option integer,
  kind text NOT NULL,
  text text NOT NULL,
  for_family boolean NOT NULL DEFAULT false,
  CONSTRAINT chat_search_lines_kind_check CHECK (kind IN ('meals', 'recipes', 'plans', 'photos'))
);

CREATE INDEX IF NOT EXISTS chat_search_lines_message_idx
  ON chat_search_lines (message_id);

CREATE INDEX IF NOT EXISTS chat_search_lines_card_idx
  ON chat_search_lines (card_id) WHERE card_id IS NOT NULL;

COMMIT;
