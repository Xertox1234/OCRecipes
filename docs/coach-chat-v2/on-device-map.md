# OCRecipes — On-Device vs Cloud AI Map

> **Update (owner, Dec 22, 2026):** on-device AI in the Coach chat is not viable yet. At launch the
> chat, quick actions included, uses cloud AI; what this note says about on-device chat is a later
> goal. See the launch scope in [README.md](README.md).

Prepared Dec 17, 2026. Rule (William's): no API by default; nothing leaves the
device unless the user approves that specific send.

## The three tiers

1. **On-device** — Apple Foundation Models (iOS), Gemini Nano (Android),
   platform vision/OCR. Free per call, offline, private.
2. **Cloud with consent** — one approved send at a time, for tasks small
   models genuinely can't do. The consent tap is part of the UX.
3. **Server (no AI)** — your own API for accounts, sync, shared data.
   Not an AI call; still needs user account consent as today.

## Feature by feature

| Feature                                                     | Tier                                        | Why                                                              |
| ----------------------------------------------------------- | ------------------------------------------- | ---------------------------------------------------------------- |
| Smart Scan classification (meal/label/menu/receipt/barcode) | On-device                                   | Platform vision classifiers handle this easily                   |
| Barcode decode                                              | On-device                                   | Never needed AI                                                  |
| Barcode product lookup (Open Food Facts / USDA / CNF)       | Server lookup                               | Database query, not AI; cache results on-device                  |
| Nutrition label OCR + field extraction                      | On-device                                   | OCR is solved; small model structures the fields                 |
| Allergen flagging from label text                           | On-device                                   | Rule + small-model matching against family profiles              |
| Receipt OCR + item extraction                               | On-device                                   | Same as labels; messier receipts may need consent-cloud fallback |
| Menu photo → dishes + rough nutrition                       | Consent-cloud                               | Needs visual reasoning + nutrition knowledge                     |
| Meal photo → nutrition estimate                             | Consent-cloud                               | The hard one: portions + ingredients. Frontier vision only       |
| Coach chat (21 tools, plan edits, pantry)                   | Consent-cloud                               | Long tool chains break small models                              |
| Coach quick actions ("log a banana", "add milk")            | On-device                                   | Short, structured intent; small model + local tools              |
| Daily summary card                                          | On-device                                   | Summarization of local data                                      |
| Recipe import from URL                                      | Server fetch + on-device parse              | Fetch is network; parsing can be local                           |
| Recipe generation                                           | Consent-cloud                               | Quality gap is real                                              |
| Cook mode, meal planner, grocery list, pantry               | On-device                                   | Deterministic logic, local data                                  |
| Family profiles + allergy severity                          | On-device                                   | Local data; sync optional via account                            |
| Community barcode verification                              | Server                                      | Shared data by definition; opt-in contribution                   |
| Voice logging (realtime)                                    | On-device speech-to-text + on-device intent | Platform STT is strong; cloud only for complex requests          |

## What this buys

- **Privacy story:** "Your photos never leave your phone unless you tap
  send." Competitors on cloud APIs can't say it.
- **Cost:** the high-volume calls (classification, OCR, summaries) become
  free. Cloud spend concentrates on meal photos and Coach sessions.
- **Offline:** scanning, logging, planning work in a dead-zone grocery store.
- **Trust moment:** the consent tap teaches users exactly when data moves.

## Risks / open questions

- On-device model availability varies by phone age (Apple Intelligence
  hardware floor; Gemini Nano device list). Need a graceful fallback:
  consent-cloud or reduced features, user's choice.
- Meal-photo accuracy is still the make-or-break metric (85–95% standard
  from the Dec 2 Coach audit) — unchanged by this architecture.
- Expo/React Native access to Apple Foundation Models and Gemini Nano
  needs native modules; budget for that bridge work.
- Coach split (quick actions local, full chat cloud) must feel like one
  Coach, not two. Route silently; only the consent prompt reveals the seam.

## Suggested order

1. Smart Scan classification + label OCR on-device (biggest volume, easiest)
2. Daily summary + quick-action logging on-device
3. Consent prompt UX for meal photo + Coach
4. Recipe generation consent-cloud

## Addendum — free tier (Dec 17, 2026, later that day)

William's strategy shift: after trial, free users currently get zero AI.
Under this map they keep every on-device feature free forever; only
consent-cloud features (meal-photo estimation, full Coach, recipe
generation, menu reading) stay paid/trial. The moat vs a general chatbot
is household context it can't have — family profiles, allergies,
pantry, log history — not the model. Full note with guardrails
(deterministic allergen matching, older-phone fallback, per-send
consent) and open decisions:
[free-tier-strategy.md](free-tier-strategy.md) in this folder.
