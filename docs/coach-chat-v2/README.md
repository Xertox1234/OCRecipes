# OCRecipes Coach Chat v2 — Spec

Dec 17, 2026. Built from four Mobbin/Refero inspiration batches ([batch 1](chat-inspiration-batch-1.md), [batch 2](chat-inspiration-batch-2.md), [batch 3](chat-inspiration-batch-3.md), [batch 4](chat-inspiration-batch-4.md)), the [on-device map](on-device-map.md), and the [free-tier strategy](free-tier-strategy.md) in this folder. Target: early 2027 release.

## Principles

1. On-device by default. Nothing leaves the phone unless the user approves that send.
2. Household context is the product. Family, allergies, pantry, history, and plan are what a general chatbot does not have; make them visible.
3. Every write is previewed. AI proposes, user confirms, then data changes.
4. Free forever means it. All on-device AI is free; Pro sells cloud power, not unlocked basics.

## Surfaces

### 1. Empty state (chat home)
- Greeting with mascot avatar (small, state-reactive).
- Streak ring and today's macro progress.
- 3-4 context-aware suggestion cards: today's plan, expiring pantry items, log last meal again, scan a label.
- Composer: text, camera, voice, attachment. On-device/cloud toggle visible in composer, default on-device.

### 2. Conversation
- User bubbles; assistant plain text with cards for structured results.
- Tool steps narrated as small rows (Checking pantry, Estimating calories), labelled "on device" or "cloud", collapsing into the result card.
- Suggestion chips after each answer (Log it, Swap protein, Add to grocery list).
- Feedback controls on assistant messages.

### 3. Confirm-to-act card
- Used for: meal log, grocery additions, plan changes, pantry updates.
- Shows preview items with per-item edit/remove, totals, accuracy warning where estimates are involved (meal photo), Accept All and Cancel.
- Allergen flags are deterministic rule-based with a "couldn't verify" state; never SLM-decided.

### 4. Photo flow
- Attach photo; preview states destination before send: "Stays on this phone" for label/receipt OCR, "Send to cloud for estimate?" for meal photos, with per-send approval.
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
- Onboarding consent screen in plain language: nothing leaves the device unless approved per send.
- Settings cards: on-device data, cloud-send log (every cloud send listed with time and what was sent), export, delete.
- Cloud-send log is a headline trust feature.

### 10. Paywall
- Leads with free forever: scanning, OCR, allergen flags, summaries, quick logging, calorie tracking on-device.
- Pro adds: meal-photo estimation, full Coach chat, recipe generation, family sync (open decision).
- Annual/monthly cards, trial, restore. Shown at cloud-feature tap, not at launch.

## Routing table

| Task | Where | Consent |
|---|---|---|
| Smart Scan classification, label/receipt OCR, allergen flagging | On-device SLM + rules | None needed |
| Daily summaries, quick-action logging, calorie tracking | On-device SLM | None needed |
| Meal-photo nutrition estimation | Cloud | Per-send |
| Full Coach chat (21 tools) | Cloud | Per-session or per-send (decide) |
| Recipe generation | Cloud | Per-send |

## Visual direction
- Warm health palette: warm off-white base, deep green accent, soft peach highlights (Refero Bevel/Headspace direction). Pull full style to DESIGN.md before build.
- Mascot small and reactive: listening, thinking, celebrating states; lip-sync in voice mode.

## Open decisions
- Older-phone fallback when on-device models unavailable (cloud with consent, or reduced features).
- Trial shape for Pro.
- Family-profile sync scope.
- Coach chat consent granularity: per-send vs per-session.

## Build order
1. Empty state + suggestion cards + composer toggle.
2. Confirm-to-act card + tool-step narration.
3. Photo consent preview + cloud-send log.
4. Memory screen.
5. Voice mode.
6. History-as-diary, proactive sheet, paywall inversion.

## Success bar
- Photo accuracy proven against the 85-95% standard before marketing meal-photo logging.
- A free user who never pays still gets a complete daily logging loop.
