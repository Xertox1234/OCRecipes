# OCRecipes — Free tier after on-device AI

> **Update (owner, Dec 22, 2026):** on-device AI in the Coach chat is not viable yet. At launch the
> chat, quick actions included, uses cloud AI; what this note says about on-device chat is a later
> goal. See the launch scope in [README.md](README.md).

Not part of that update: the launch Free and Pro limits for a cloud chat have not been confirmed.

Prepared Dec 17, 2026, from William's direction in chat that day.
Status: strategy note, not implemented.

## What changed

- **Before:** trial ends → free users get zero AI. Every AI call was a paid
  API call, so free had to be crippled to control cost.
- **Now:** free users keep every AI feature the local model can handle,
  indefinitely, at zero marginal cost. The gate moves from
  "AI vs no AI" to "local brain vs cloud brain."
- **Rule (William's):** no API by default; nothing leaves the device
  unless the user approves that specific send.
- **Target:** release early 2027.

## The competitive frame

A general chatbot can already estimate calories from a meal photo.
OCRecipes free cannot win as "a recipe app with some AI" or on a single
answer. It wins as a _system_ the chatbot doesn't have:

- **Household context** — family members, allergies and severity, who is
  eating tonight.
- **Accumulated data** — log history, pantry stock, what was cooked,
  the half-built grocery list.
- **Friction** — one tap inside the app vs open chat, upload, prompt,
  copy numbers back.
- **Privacy** — on-device processing vs a photo leaving the phone.

Design test for every free feature: _does this use context a chatbot
can't have?_ If not, it's table stakes, not the moat.

## Free vs paid, by tier

### Free forever (on-device, zero marginal cost)

- Smart Scan classification (meal / label / menu / receipt / barcode)
- Barcode decode; product lookup cached on-device
- Nutrition-label OCR + field extraction
- Allergen flagging against family profiles (see safety note below)
- Receipt OCR + item extraction (messy receipts: reduced result, not a
  silent cloud send)
- Coach quick actions: "log a banana", "add milk", summaries,
  calorie/macro tracking questions over the local log
- Daily summary card
- Cook mode, meal planner, grocery list, pantry (deterministic + local)
- Family profiles and allergy severity, stored on-device
- Voice logging: on-device speech-to-text + local intent

### Paid / trial (cloud, only with per-send consent)

- Meal-photo nutrition estimation (portions + ingredients)
- Full Coach: multi-step planning across family, pantry, plan
  (e.g. "plan next week around a peanut allergy, use up the chicken,
  dinners under 600 calories")
- Recipe generation
- Menu photo → dishes + rough nutrition

The upgrade pitch stays honest: free is a complete system; paid is the
bigger brain for the hard visual and planning work — exactly the calls
that cost money per use.

## Guardrails before this ships

1. **Allergy safety is deterministic, not SLM-decided.** The local model
   may extract ingredients from a label; matching against allergy
   profiles and severity must be rule-based code, with an explicit
   "couldn't verify" state instead of a silent pass. A small model
   missing an allergen is a safety bug, not a quality bug.
2. **Older phones.** Apple Foundation Models / Gemini Nano have hardware
   floors. Free users on older phones need a defined fallback —
   reduced features stated plainly, or consent-cloud — chosen by the
   user, never a silent send and never a surprise dead end after trial.
3. **One Coach, two brains.** Routing must feel like one Coach. Simple
   requests resolve locally; only the consent prompt reveals the seam.
   Never make free users feel they got a "lite" personality.
4. **Consent is per-send and specific.** "Send this photo for nutrition
   estimation?" — not a blanket cloud toggle buried in settings.
5. **Family data stays local by default.** Sync, if offered, is an
   explicit account choice. The privacy pitch only works if household
   allergy data isn't quietly uploaded.
6. **Meal-photo accuracy still gates paid.** The 85–95% standard from
   the Dec 2 Coach audit is unchanged; on-device architecture doesn't
   fix the hard feature, it just stops charging free users for the
   easy ones.

## Suggested build order (extends the on-device map)

1. Smart Scan classification + label OCR on-device (biggest volume)
2. Daily summary + quick-action logging on-device
3. Deterministic allergen matching + "couldn't verify" state
4. Free/paid gating rework: local features ungated after trial,
   cloud features behind trial/paid + consent
5. Consent prompt UX for meal photo + full Coach
6. Older-phone fallback path

## Open decisions (William's)

- Older-phone fallback: reduced free features, or consent-cloud for
  free users too (reintroduces per-user cost)?
- Does the trial showcase full Coach / meal-photo, then drop to the
  free local tier — or is there no trial, free local forever + paid
  cloud as the only upsell?
- Family-profile sync: local-only at launch, or account sync from day one?
