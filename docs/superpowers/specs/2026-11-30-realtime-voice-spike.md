# Realtime voice spike (Coach roadmap V0)

Date: 2026-11-30. Research only: no code changed. It answers the three V0
questions so V3 (interruptible spoken conversation) can be planned.

**How sure these figures are.** OpenAI's and Google's documentation sites
could not be opened from the research machine, so the prices below come from
search results and third-party price lists, which do not always agree with
each other. Check every figure against the providers' own pricing pages
before V3 is budgeted. Where sources disagreed, both figures are given.

## What V2 does today, for comparison

The hands-free loop (PR #2037) is three separate steps:

1. The phone turns speech into text (`expo-speech-recognition`, on the phone).
2. The text goes to the normal Coach chat (OpenRouter, a text model).
3. The phone reads the reply aloud (`expo-speech`, on the phone).

Steps 1 and 3 cost nothing. A spoken turn costs the same as a typed one.
The user cannot interrupt, because the microphone is shut while the phone
speaks: without echo cancelling, the microphone would hear the Coach.

"Realtime" means a different kind of model. It takes audio in and sends audio
out, streamed both ways at once, over a long-lived connection. It hears the
user start talking and stops its own speech (barge-in). That is what V3 needs.

## Question 1: which provider carries realtime audio

**OpenRouter does not.** It has a speech-to-text endpoint, a text-to-speech
endpoint (both added in May 2026), and audio models such as `gpt-audio-mini`
through chat completions. All of these are request-and-reply calls. None of
its pages describe a realtime session (a WebSocket or WebRTC connection that
streams both ways). So V3 cannot ride the current OpenRouter route.

Two providers offer realtime speech-to-speech:

|                        | OpenAI Realtime                                                                                                                                             | Google Gemini Live                                                                                                                                                                       |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Models (late 2026)     | `gpt-realtime-2.1`, `gpt-realtime-2.1-mini`                                                                                                                 | Gemini Live models (names change fast, see below)                                                                                                                                        |
| How the phone connects | WebRTC straight to OpenAI. The server mints a short-lived key (`/v1/realtime/client_secrets`, valid about a minute), so the real key never ships in the app | A WebSocket session. On Vertex the phone cannot hold the service-account key, so our server would relay the audio, or a media server (LiveKit) sits in the middle                        |
| Tools (function calls) | Yes                                                                                                                                                         | Yes                                                                                                                                                                                      |
| Fits current rulings?  | **No, not without a new ruling.** The rulings say "No OpenAI-direct fallback anywhere"; this would be a new direct OpenAI route with its own data terms     | **Partly.** Vertex is already the backup route, with credentials and a privacy-page line in place. But a Live model is not `gemini-3.8-flash`, and the rulings say to stay on that model |

Either way, the owner has to decide. Either choice is a new model, and OpenAI
would also be a new data path.

Gemini Live model names have changed fast. Sources name a 3.8 Live model, a
2.5 Flash Native Audio model and a 3.1 Flash Live preview, and give clashing
shutdown dates (17 November vs 13 December 2026) for the older ones. Expect to
move models more often than on the text route.

## Question 2: which React Native native module

Realtime voice needs a native module. It must stream the microphone with echo
cancelling, so the model does not hear itself through the speaker. The app
already uses a dev-client build (camera features), so a native module is
allowed. It will not run in Expo Go.

- **`react-native-webrtc` + `@config-plugins/react-native-webrtc`.** This is
  the standard choice for OpenAI's WebRTC route: the phone talks to OpenAI
  directly. The config plugin sets the microphone permission text and the
  Android build settings at prebuild. Known costs:
  - a Metro `resolveRequest` workaround for an `event-target-shim` version
    clash;
  - plugin and library versions must be paired per Expo SDK. Whether a pair
    exists for SDK 58 was not confirmed (the npm page could not be read).
- **LiveKit (`@livekit/react-native`, `@livekit/react-native-expo-plugin`).**
  The phone joins a LiveKit room over WebRTC. A LiveKit "agent" process, run
  by us with the provider key, talks to OpenAI Realtime or Gemini Live (both
  have plugins, in Node and Python). Pros:
  - echo cancelling and network handling are LiveKit's job;
  - the key stays on our side;
  - Vertex works without a hand-written relay.

  Costs: a new service to run, and LiveKit Cloud's own per-minute price (not
  researched here). Their Expo starter app is
  `livekit-examples/agent-starter-react-native`. LiveKit's iOS WebRTC build
  moves off CocoaPods trunk after 2 December 2026, and its plugin already
  points at LiveKit's own podspec source.

**Echo cancelling must be tested on a real phone. It is the riskiest part.**
iOS cancels echo in hardware only when the audio session is in a voice-chat
mode. Developers using `react-native-webrtc` with OpenAI Realtime have
reported the model "hearing itself" on the speaker, while headphones worked.
The fixes they reported:

- set the audio session yourself, with a small native module or
  `react-native-incall-manager`;
- turn on OpenAI's "far field" noise reduction.

Android echo cancelling varies by phone. A first V3 step should be a
throwaway build that proves barge-in on the speaker, on one iPhone and one
Android phone, before any Coach work.

## Question 3: what a minute costs

Realtime models bill audio as tokens. Assumptions for the table:

- A conversation minute is half user speech and half Coach speech.
- OpenAI counts user audio at 1 token per 100 ms and model audio at 1 token
  per 50 ms.
- Google counts 25 tokens per second of audio.

| Model                                    | Audio in / out per 1M tokens | Speech alone, per conversation minute  | Published estimates with context                         |
| ---------------------------------------- | ---------------------------- | -------------------------------------- | -------------------------------------------------------- |
| `gpt-realtime-2.1`                       | $32 / $64                    | about $0.05                            | $0.05 to $0.11                                           |
| `gpt-realtime-2.1-mini`                  | $10 / $20                    | about $0.015                           | $0.016 to $0.05                                          |
| Gemini Live (current default)            | $3 / $12                     | about $0.011                           | not published; Google quotes ~$0.037 per minute of audio |
| V2 today (phone speech, OpenRouter text) | text only                    | a typed turn's cost, well under a cent |                                                          |

**Context makes the price grow.** Both providers re-bill the whole
conversation so far as input on every turn. OpenAI bills it mostly at the
cached rate (mini: $0.30 per 1M tokens). So a long conversation costs more
per minute than a short one, and the Coach's long system prompt and tool list
add to every turn. That is why the published estimates are higher than the
speech-alone figure.

Rough scale for budgeting: a user who talks for 10 minutes a day on the mini
model costs about $0.15 to $0.50 a day, or $5 to $15 a month. That is far
above any text feature, so V3 needs:

- a daily minute cap;
- a plan gate.

This matches the roadmap's standing caution: "realtime voice costs the most".

## Problems V3 has to solve, beyond the three questions

1. **The safety screen.** Today every Coach reply passes the text safety
   screen (`containsUnsafeCoachAdvice`) before the user sees it. A realtime
   model speaks as it generates. Its transcript arrives alongside the audio,
   so a screen on the transcript can cut the audio off, but only after the
   start of a harmful sentence has been heard. The owner's ruling (block real
   harm only) still applies. V3 needs a decision on how to meet it, for
   example:
   - cut off and apologise when the transcript trips the screen;
   - or keep the realtime model to conversation, and send anything risky to
     the normal text Coach.
2. **The Coach's tools and cards.** Realtime models can call tools, but the
   Coach's prompt, intent routing (`coach-intent-classifier.ts`) and write
   cards are built for the chat route. A voice session would need:
   - a smaller tool set;
   - a way to show cards in the chat while talking;
   - confirmations by voice or by tap.
3. **Plan rules and limits.** The minutes need counting toward a cap, in the
   same way as the photo credits.

## Recommendation

1. Owner decision first: OpenAI Realtime (a new direct route) or Gemini Live
   on Vertex (the existing backup provider, but a new model). Both need a
   ruling.
2. Then a one-session proof on real phones: barge-in on the speaker with echo
   cancelling, using the chosen provider and `react-native-webrtc`, or LiveKit
   if a relay is needed. No Coach features in it.
3. Only then plan V3 itself: tools, cards, the safety cut-off, minute caps.

Until then, V2 (free phone speech plus the normal chat) stays the cheap
default. V3 would be an extra mode on top of it, not a replacement.

## Sources

- OpenRouter audio APIs: https://openrouter.ai/blog/announcing-audio-apis,
  https://openrouter.ai/docs/features/multimodal/audio,
  https://openrouter.ai/openai/gpt-audio-mini
- OpenAI Realtime (pricing, costs, WebRTC, client secrets):
  https://developers.openai.com/api/docs/pricing,
  https://developers.openai.com/api/docs/guides/realtime-costs,
  https://developers.openai.com/api/docs/guides/realtime-webrtc
- Third-party realtime price lists: https://www.cekura.ai/blogs/openai-realtime-api-pricing,
  https://www.layer3labs.io/guides/openai-realtime-api-pricing,
  https://www.eesel.ai/blog/gpt-realtime-mini-pricing
- Gemini Live pricing: https://ai.google.dev/gemini-api/docs/pricing,
  https://www.cekura.ai/blogs/gemini-live-api-pricing,
  https://www.developersdigest.tech/voice-agents/gemini-live-api,
  https://discuss.ai.google.dev/t/live-api-pricing-audio-tokens-second-silent-audio/92653
- react-native-webrtc: https://github.com/react-native-webrtc/react-native-webrtc,
  https://npmjs.com/package/@config-plugins/react-native-webrtc
- LiveKit: https://github.com/livekit/client-sdk-react-native-expo-plugin,
  https://docs.livekit.io/agents/models/realtime/plugins/openai,
  https://docs.livekit.io/agents/models/realtime/plugins/gemini,
  https://docs.livekit.io/home/quickstarts/expo/
- Echo cancelling reports: https://community.openai.com/t/real-time-model-is-hearing-and-talking-to-itself-in-a-loop/1066520/5,
  https://groups.google.com/g/discuss-webrtc/c/Ci_PCR6BJ7o/m/57b-5jfOAwAJ

## Step 1: the phone test (added 2026-12-01)

Owner ruling 2026-11-30: OpenAI Realtime, direct. The proof build adds:

- `react-native-webrtc` 155.0.1, `@config-plugins/react-native-webrtc` 15.0.2
  and `react-native-incall-manager` 4.3.0, pinned exactly. The plugin's
  version table stops at Expo SDK 56, so the SDK 58 pairing is untested
  until a native build runs. Version 155 carries its own copy of
  `event-target-shim`, so the Metro workaround above is not needed.
- `react-native-incall-manager` puts the phone in a call-style audio session
  (iOS runs its echo cancelling only in that mode) and switches the
  loudspeaker on and off. WebRTC alone plays through the earpiece.
- `POST /api/realtime-voice-test/session`: mints a one-minute key on
  `gpt-realtime-2.1-mini`, with "far field" noise reduction and barge-in on.
  It answers 404 unless `REALTIME_VOICE_TEST_ENABLED=true`, and always in
  production.
- A test screen at Settings → "Realtime voice test", in development builds
  only. The native modules load when Start is tapped, so an older installed
  binary cannot crash on them.

How to run it (the owner, on real phones):

1. In `.env`: `AI_INTEGRATIONS_OPENAI_API_KEY=<key>` and
   `REALTIME_VOICE_TEST_ENABLED=true`. Then `npm install` and
   `npm run server:dev`.
2. Rebuild the dev client on a device: `npx expo run:ios --device` (and
   `npx expo run:android` for an Android phone).
3. Settings → Realtime voice test → Start. Allow the microphone.
4. Tap "Tell a long story" with the phone on the table, loudspeaker on.
   While it talks, say "Stop, what's two plus two?".
5. Check:
   - the voice stops within about a second, and the count goes up;
   - the log has no "You:" line you never said (that would be the model
     hearing itself);
   - it answers your question, not its own story.
6. Repeat with the loudspeaker off (earpiece) and with headphones.

Report per phone: did barge-in work on the speaker, and did any phantom
"You:" lines appear. A session costs well under a cent a minute on the mini
model.
