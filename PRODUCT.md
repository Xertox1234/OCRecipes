# Product

<!-- impeccable:product-schema 1 -->

Scope: the OCRecipes phone app (`client/`, iPhone and Android). The website in `web/` is its own
product (Cookbook Creation and a meal planner) with its own `web/DESIGN.md`; it is not covered here.

## Platform

adaptive

## Users

- **Primary: the family meal planner.** The person who plans, shops and cooks for a household
  whose members have different needs and allergies. They use the app to plan the week, build the
  grocery list, and check that what they cook suits everyone at the table.
- **Also: the home cook tracking food.** Someone who cooks at home and logs what they eat against
  calorie and protein goals.

## Product Purpose

OCRecipes is a nutrition tracker built around cooking. People log food by pointing the camera at
it, plan meals and groceries for themselves and their family, keep their own recipes as
cookbooks, and talk to an AI nutrition Coach that can act on their behalf. Success is a household
that eats to its goals and needs with as little typing and checking as possible.

## Positioning

All four of these are what the owner wants every future design to protect:

- **The camera does the logging.** Barcode, nutrition label, front-of-pack label, meal photo,
  restaurant menu and grocery receipt scans replace typing.
- **A Coach that acts.** The Coach logs food, changes meal plans and adds to the grocery list
  through cards the user confirms, not only advice in chat.
- **Allergy and family awareness everywhere.** Nine common allergens with severity, a "possible
  allergen" warning for ambiguous foods, and family profiles that the planner, recipes and Coach
  all read.
- **Your own cookbook.** Recipes the user writes, imports or generates become their own
  cookbooks.

## Operating Context

- In a shop: barcode and batch scans, receipt capture, the grocery list.
- In the kitchen: cook mode and cook-session capture, recipe chat.
- At the table or a restaurant: meal photos, menu scans, quick log.
- Planning at home: the weekly meal plan, family profiles, the Coach chat (text; voice for
  premium).
- Light and dark appearance follow the system; the app is portrait-only.

## Capabilities and Constraints

- Free and premium tiers. Some features are premium only (for example realtime voice, some scan
  types and family features).
- Product rules the owner has settled live in `docs/OWNER_RULINGS.md` and bind design work too,
  among them: the Coach blocks real harm only and normal food talk is never blocked; a possible
  allergen never removes a diet icon; Coach notes depend on health-data consent and hold no
  medical conditions or medications; two-step sign-in is optional and never forced.
- The app is Expo / React Native; native folders are generated and never hand-edited.

## Brand Commitments

- Name: OCRecipes. The AI assistant is called "Coach".
- **The "Line" redesign** (owner ruling 2026-12-24): white or near-black screens, one accent colour the
  user picks from seven (orange to start), small text, cards that open a part at a time. The logo is "Words": two lines above a
  bowl, with the name in Lexend. `DESIGN.md`
  and `docs/superpowers/specs/2026-12-24-line-redesign-design.md` are the visual authority.

## Evidence on Hand

- The app has no public users yet and no store listings. There are no testimonials, ratings,
  usage numbers or press; future work must not invent any.

## Product Principles

1. **The user is the safety net; the app is the backstop.** The person cooking entered their
   family's allergies and knows them. Allergy features warn and help; they are never presented as
   preventing accidents, and the app doesn't lecture.
2. **Show, don't police.** Normal food talk and low-calorie meals pass; only real harm is
   blocked.
3. **Less typing.** When the camera or the Coach can capture something, it should, with the user
   confirming rather than entering.
4. **One household, many needs.** Plans, recipes and the Coach consider everyone the user cooks
   for.

## Accessibility & Inclusion

- VoiceOver (iOS) and TalkBack (Android) are first-class; the binding rules are in
  `docs/rules/accessibility.md`.
- Both light and dark appearance are supported; motion respects the system's reduced-motion
  setting.
