# OCRecipes Coach Chat v2 — Spec

Dec 17, 2026. Built from four Mobbin/Refero inspiration batches ([batch 1](chat-inspiration-batch-1.md), [batch 2](chat-inspiration-batch-2.md), [batch 3](chat-inspiration-batch-3.md), [batch 4](chat-inspiration-batch-4.md)), the [on-device map](on-device-map.md), and the [free-tier strategy](free-tier-strategy.md) in this folder. Target: early 2027 release.

> **Launch scope (owner, Dec 22, 2026):** the Coach chat runs on cloud AI at launch. On-device AI in
> the chat is not viable yet and is a later goal; parts marked **Later** wait for it. The app
> launches with only the new Coach (the one behind `coachV2`): no switch and no old Coach.
>
> **Where this spec and a ruling differ, `docs/OWNER_RULINGS.md` wins.** For example: no starter
> prompts on the empty chat, one continuous chat, no animated Coach character for now, and today's
> look stays. The build follows the Coach v2 phase specs in `docs/superpowers/specs/`.

## Principles

1. Cloud AI in the chat at launch, only after the user allows AI features. Never say that chats stay on the phone. **Later:** on-device by default.
2. Household context is the product. Family, allergies, pantry, history, and plan are what a general chatbot does not have; make them visible.
3. Every write is previewed. AI proposes, user confirms, then data changes.
4. Free forever means it. Chat costs money on every message at launch, so its Free and Pro limits are an open decision. **Later:** all on-device AI is free and Pro sells cloud power.

## Surfaces

### 1. Empty state (chat home)

- Greeting with mascot avatar (small, state-reactive).
- Streak ring and today's macro progress.
- 3-4 context-aware suggestion cards: today's plan, expiring pantry items, log last meal again, scan a label.
- Composer: text, camera, voice, attachment. **Later:** a visible on-device/cloud toggle, default on-device.

### 2. Conversation

- User bubbles; assistant plain text with cards for structured results.
- Tool steps narrated as small rows (Checking pantry, Estimating calories), collapsing into the result card. **Later:** each labelled "on device" or "cloud".
- Suggestion chips after each answer (Log it, Swap protein, Add to grocery list).
- Feedback controls on assistant messages.

### 3. Confirm-to-act card

- Used for: meal log, grocery additions, plan changes, pantry updates.
- Shows preview items with per-item edit/remove, totals, accuracy warning where estimates are involved (meal photo), Accept All and Cancel.
- Allergen flags are deterministic rule-based with a "couldn't verify" state; never SLM-decided.

### 4. Photo flow

- Attach photo; preview states where the photo goes before it is sent. Say "Stays on this phone" only for a step that really does. Meal photos ask "Send to cloud for estimate?" with per-send approval (Dec 17 spec, not re-confirmed for launch).
- Result returns as confirm card, not auto-logged.

### 5. Voice mode

- Full-screen mode, waveform, call-style controls, live transcript.
- Spoken log ("two eggs and toast") returns confirm card in chat; transcript saved to history.
- On-device speech where platform allows.

### 6. Memory ("What Coach knows")

- Editable list: household members, allergies, preferences, pantry staples, goals.
- Each item shows source (you told me, from a scan) with edit/delete.
- Memory banner in chat when a remembered fact is used.

### 7. History

- Grouped by day, each conversation carries its logged outcome.
- Search by meal, food, or keyword. History doubles as food diary.

### 8. Proactive

- Morning sheet: today's plan, expiring items, one suggestion. Dismissible, chips to act.
- No nagging pushes; at most one gentle daily prompt, user-controlled.

### 9. Privacy

- Onboarding consent screen in plain language: which companies run the AI, what each receives, and a way to keep AI off (today's AI features screen). **Later:** nothing leaves the device unless approved per send.
- Settings cards: AI features, "What was sent to AI" (each send with its time and the kinds of data in it), export, delete.
- The log is in at launch (owner, 2026-12-25). Spec: `docs/superpowers/specs/2026-12-25-ai-send-log-design.md`.

### 10. Paywall

- Leads with what stays free. The list depends on the Free and Pro limits (open decision). **Later:** scanning, OCR, allergen flags, summaries, quick logging and calorie tracking on-device.
- Pro adds (Dec 17 list; the chat's share depends on the open Free and Pro limits): meal-photo estimation, full Coach chat, recipe generation, family sync (open decision).
- Annual/monthly cards, trial, restore. Not shown when the app opens. **Later:** shown at cloud-feature tap; when it shows for a cloud chat depends on the same limits.

## Routing table

At launch every AI request made in the chat goes to the cloud, under the AI features permission.
The table below is the **Later** target.

| Task                                                            | Where                 | Consent                          |
| --------------------------------------------------------------- | --------------------- | -------------------------------- |
| Smart Scan classification, label/receipt OCR, allergen flagging | On-device SLM + rules | None needed                      |
| Daily summaries, quick-action logging, calorie tracking         | On-device SLM         | None needed                      |
| Meal-photo nutrition estimation                                 | Cloud                 | Per-send                         |
| Full Coach chat (21 tools)                                      | Cloud                 | Per-session or per-send (decide) |
| Recipe generation                                               | Cloud                 | Per-send                         |

## Visual direction

- Warm health palette: warm off-white base, deep green accent, soft peach highlights (Refero Bevel/Headspace direction). Pull full style to DESIGN.md before build.
- Mascot small and reactive: listening, thinking, celebrating states; lip-sync in voice mode.

## Open decisions

- Free and Pro limits for a chat that runs on cloud AI.
- Re-confirm for launch: per-send approval for meal photos.
- **Later:** older-phone fallback when on-device models unavailable (cloud with consent, or reduced features).
- Trial shape for Pro.
- Family-profile sync scope.
- Coach chat consent granularity: per-send, per-session, or today's one permission.

## Build order

1. Empty state + suggestion cards. (Composer toggle: **Later**.)
2. Confirm-to-act card + tool-step narration.
3. Photo consent preview (re-confirm for launch) + the log of what was sent (in, 2026-12-25).
4. Memory screen.
5. Voice mode.
6. History-as-diary, proactive sheet, paywall inversion.

## Success bar

- Photo accuracy proven against the 85-95% standard before marketing meal-photo logging.
- A free user who never pays still gets a complete daily logging loop.
