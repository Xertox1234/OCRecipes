# Coach v2, Phase 3: the two show-off flows

Status: in build (2026-12-16). Plan: "How we build the new Coach chat", Phase 3
(https://claude.ai/artifact/BhgNVLTriAC2xyTcwSqFXQ). Layout from the approved Phase 0 mockups
(https://claude.ai/artifact/5joqVHP3Fd5SdBh4rV9ATj), in today's look. Builds on Phase 2
(`2026-12-16-coach-v2-phase2-home-design.md`), stacked on its PRs.

The two flows Will wants to show people:

1. **Lunch photo to calories.** Snap a friend's lunch in the Coach; a meal estimate card comes
   back with the foods as chips, a calorie range, a portion ruler, a "cooked in oil or butter?"
   question, and "Just curious" or "Log it".
2. **Hold the mic for a smoothie.** Hold the mic, say "give me a smoothie recipe"; the words
   show live, the Coach answers with a recipe preview that morphs into the full recipe in the
   chat.

## Decisions

| Topic                   | Decision                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Write cards in the home | The home now sends card capabilities (`writeCards` plus the card kinds today's Coach sends), so write cards are live: edits and Save work as in today's Coach. As there, the live write card acts wherever it sits in the chat until a newer write card replaces it (`CoachCardHost`'s `liveCardId`); only locked write cards fold to read-only receipts.                                                                                       |
| Camera                  | The home's composer gets today's camera button and photo send (`useCoachPhotoSend`, `/api/chat/conversations/:id/photo`), aimed at the main conversation. On-device ML Kit pre-read for labels works as today.                                                                                                                                                                                                                                  |
| Meal estimate           | A new presentation of the food write card when it came from a meal photo, not a new write path: Save still goes through the food card's confirm and undo. The server marks a meal photo's payload `fromPhoto` and gives each item the photo model's `confidence`. Both are optional fields that older apps ignore (they draw today's food card), so no capability flag is needed; the portion and oil edits are refused on any other food card. |
| Range, not one number   | Shown as low to high calories. Each item's spread comes from the photo model's own confidence for that item (more spread when it is less sure), computed in `shared/` so the server and app agree. No new model call.                                                                                                                                                                                                                           |
| Portion ruler           | A whole-meal portion edit (0.5x to 2x in quarter steps) added to the food card's edits, applied at save. The per-item counts stay.                                                                                                                                                                                                                                                                                                              |
| Hidden fat              | A fixed question, "Cooked in oil or butter?" with None, A little (1 tsp oil) and A lot (1 tbsp oil). The answer adds a "Cooking oil" row on save from a fixed nutrition value, not a model guess. Wording warns nothing; it is an estimate like the rest.                                                                                                                                                                                       |
| Just curious            | Folds the card to a receipt ("About 550 to 700 kcal, not logged") without saving. The card can still be opened and logged while it is the newest reply.                                                                                                                                                                                                                                                                                         |
| Morph                   | The card host grows a preview into the full card in place (measure, then animate height and content with the `morph` spring); a cross-fade under Reduce Motion. Today's `CoachCardSheet` stays the "open full screen" step.                                                                                                                                                                                                                     |
| Recipe hero             | The recipe card's preview (photo, title, time, calories) morphs into the full recipe in the chat: yield chips, ingredients, steps, and Add to plan, Add to groceries, Start cooking (existing actions).                                                                                                                                                                                                                                         |
| Voice                   | Hold the mic to talk, with a live waveform and the words as they are heard; slide up to lock hands-free; release to send. Reuses today's speech plumbing (`CoachMicButton`, `coach-voice-utils`). No realtime voice (V3 stays off).                                                                                                                                                                                                             |
| Thinking states         | While a reply or photo is in flight, a named step line ("Looking at your photo", "Finding nutrition") and a skeleton of the card that's coming.                                                                                                                                                                                                                                                                                                 |
| Paid AI                 | None new. The meal photo uses today's analysis call; any prompt tuning for better estimates waits for Will's OK.                                                                                                                                                                                                                                                                                                                                |

## PRs, in build order

1. Live write cards in the home: send card capabilities, keep edits per card on the screen,
   the live write card acts until a newer one replaces it. Spec (this file).
2. Camera in the home composer, with the photo thinking state (named steps, card skeleton).
3. Server: `fromPhoto` and per-item confidence on photo food payloads, the portion and
   cooking-oil edits applied at save; the range helper in `shared/lib/meal-estimate.ts`.
4. Meal estimate hero card on the kit: scanning shimmer, food chips, range, PortionRuler,
   oil question, Just curious / Log it.
5. Card host morph: preview to full in place, Reduce Motion cross-fade.
6. Recipe hero: preview and full view with yield chips and the three actions.
7. Voice UI: hold-to-talk waveform with live words, slide up to lock.

## Gate

Will shows both flows to someone on his phone and they feel instant.

## Out of scope

Composed cards (Phase 5), other hero cards (Phase 4), realtime voice, any paid AI call or prompt
tuning, any OTA update.
