# Chat features inspiration — first batch (Dec 17, 2026)

Pulled from Mobbin + Refero (both connected Dec 17, 2026) for the advanced chat features subgoal. Themes: chat entry / empty state, suggested prompts, confirm-to-act cards, onboarding flows.

## Empty state and suggested prompts

- [Google Gemini (Mobbin)](https://mobbin.com/screens/0ad6d88c-71be-4e67-a25b-d34e57ff863d) and [Muse (Mobbin)](https://mobbin.com/screens/b478b6cf-ec17-45f5-81d1-90fa34b87c70) lead the empty-state results: greeting plus tappable suggestion chips/cards, composer anchored at bottom.
- [Microsoft Copilot (Refero)](https://refero.design/screens/ffbd0f90-e4e6-48d7-b2ba-785a66f44e91): logo, tagline, example prompt cards, model toggle, composer with text, voice, and camera. The model toggle is worth noting for OCRecipes: a visible on-device vs cloud switch could make consent tangible instead of a hidden setting.
- [Genie (Refero)](https://refero.design/screens/d08d9230-10fe-42d5-b4a2-7fc2f36ddb1c): minimal conversation with a memory banner. Memory made visible in-chat is a pattern to steal for household context: show what Coach remembers, let users correct it.

## Confirm-to-act cards

- [Structured AI (Refero)](https://refero.design/screens/07241b9f-1102-4131-b525-7d271dfefb18): AI-generated plan in a modal, collapsible preview, "Accept All", accuracy warning, individual task cards. This is the confirm-to-act shape: preview everything, accept all or edit per item, warn where AI may be wrong.
- [Structured plan preview (Refero)](https://refero.design/screens/26f45356-2e52-4e7a-b01b-3bb40fa8380f): generated plan preview with warning note before anything is scheduled.
- Mobbin confirm-card results include [Gemini](https://mobbin.com/screens/76993f5e-7ee0-43a7-b570-29bfa4971c0e), [N26](https://mobbin.com/screens/c0f88494-8e24-48ab-aaea-7e15c38da5df) (banking-grade confirmation), and [Muse](https://mobbin.com/screens/3c210bef-a10c-4953-ab0d-abce88f174da).

## Onboarding flows

- Mobbin flows: [Gemini onboarding](https://mobbin.com/flows/5271df1b-ad6c-423c-b6d1-72cd5e23cb25?tab=screens), [ChatGPT chat](https://mobbin.com/flows/8ebab232-a85f-43f9-a92e-c486202e734c?tab=screens), [Muse account setup](https://mobbin.com/flows/521dff1d-eb2c-4671-93c6-0783820a43b0?tab=screens), [Claude onboarding, 13 screens](https://mobbin.com/flows/b2b69e75-9b22-4e3e-8373-0efbffe8fedf?tab=screens).
- Refero: [ChatGPT new conversation flow](https://refero.design/flows/7007) shows prompt chips teaching capability in the first exchange; [WURRD](https://refero.design/flows/7862) shows suggested prompt leading to generated content, relevant to Learning Studio tutor.

## Patterns to apply

1. Empty state is a menu, not a blank: greeting, 3-4 context-aware suggestion cards (pantry, today's plan, last scan), composer with camera and voice.
2. Confirm-to-act card for anything that writes data: preview, per-item edit, accept all, accuracy warning where estimates are involved (meal photo calories).
3. Visible model/privacy toggle in composer: on-device by default, cloud only when tapped. Consent as UI, not settings.
4. Memory banner: surface what the assistant remembers about the household, correctable in place.
5. First conversation teaches: prompt chips in onboarding that demonstrate the best trick (scan a label, log by photo) instead of a feature tour.
