// V3 realtime voice: the server-side sideband test (spec
// docs/superpowers/specs/2026-12-03-coach-realtime-voice-design.md, §2).
//
// A headless Chromium stands in for the phone. The script places a call with
// our API key, joins it over the sideband, has the "phone" speak a question
// (played through Web Audio once the sideband is up, so no event is missed),
// checks the user's transcript and how long it took, starts and cancels a
// reply, plays a short reply to its end (does the sideband learn when it has
// been heard?), deletes the user's turn, sends a session.update from the
// phone, then hangs up. It prints what it saw.
// Costs a few cents (one short TTS clip, about a minute of realtime audio).
//
// Needs a network that carries WebSockets and WebRTC media. Claude cloud
// sessions do not (2026-12-06): placing and hanging up a call passed there,
// the join and the audio did not.
//
// Run on a laptop:
//   npm i --no-save playwright@1.63.0 ws@8 && npx playwright install chromium   # once
//   OPENAI_API_KEY=sk-... node scripts/realtime-sideband-test.mjs
// Behind an HTTPS proxy that adds the key itself (HTTPS_PROXY set), leave
// OPENAI_API_KEY unset; that path also needs https-proxy-agent@7.
import { createRequire } from "node:module";
import fs from "node:fs";
import { Buffer } from "node:buffer";

const require = createRequire(import.meta.url);
const { ProxyAgent, fetch, FormData } = require("undici");
const WebSocket = require("ws");
const loadPlaywright = () => {
  try {
    return require("playwright");
  } catch (err) {
    try {
      // Claude cloud containers keep Playwright outside the project.
      return createRequire("/opt/node22.orig/lib/node_modules/")("playwright");
    } catch {
      throw err;
    }
  }
};
const { chromium } = loadPlaywright();

const KEY = process.env.OPENAI_API_KEY;
const PROXY = process.env.HTTPS_PROXY;
if (!KEY && !PROXY) {
  console.error("Set OPENAI_API_KEY (or run behind a proxy that adds it).");
  process.exit(2);
}
const MODEL = "gpt-realtime-2.1-mini";
const API = "https://api.openai.com/v1";
// Behind the proxy the placeholder is overwritten with the real key.
const AUTH = { Authorization: `Bearer ${KEY ?? "proxy-injected"}` };
const CA_PATH = "/root/.ccr/ca-bundle.crt";
const CA = fs.existsSync(CA_PATH) ? fs.readFileSync(CA_PATH) : undefined;
const dispatcher = PROXY
  ? new ProxyAgent({ uri: PROXY, requestTls: { ca: CA } })
  : undefined;
const t0 = Date.now();
const log = (...a) =>
  console.log(`[${((Date.now() - t0) / 1000).toFixed(1)}s]`, ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const post = (url, init = {}) =>
  fetch(url, {
    method: "POST",
    dispatcher,
    ...init,
    headers: { ...AUTH, ...init.headers },
  });
const results = {};

// 0. A short spoken question. Error bodies are not printed: a 401 body
// quotes the (masked) key.
const speech = await post(`${API}/audio/speech`, {
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    model: "gpt-4o-mini-tts",
    voice: "alloy",
    input: "What is a good snack before a morning run?",
    response_format: "wav",
  }),
});
if (!speech.ok) throw new Error(`speech request failed: ${speech.status}`);
const questionWav = Buffer.from(await speech.arrayBuffer());
log("made spoken question");

// 1. The "phone": its microphone is a Web Audio stream that stays silent
// until the script plays the question into it.
const browser = await chromium.launch({
  args: ["--autoplay-policy=no-user-gesture-required"],
});
let callId = null;
let ws = null;
try {
  const page = await browser.newPage();
  page.on("console", (m) => log("phone:", m.text()));
  await page.route("https://phone.test/", (r) =>
    r.fulfill({ contentType: "text/html", body: "<p>phone</p>" }),
  );
  await page.route("https://phone.test/q.wav", (r) =>
    r.fulfill({ contentType: "audio/wav", body: questionWav }),
  );
  await page.goto("https://phone.test/");
  const offer = await page.evaluate(async () => {
    const ctx = new AudioContext();
    const mic = ctx.createMediaStreamDestination();
    const buf = await ctx.decodeAudioData(
      await (await fetch("/q.wav")).arrayBuffer(),
    );
    window.playQuestion = () => {
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(mic);
      src.start();
      return buf.duration;
    };
    const pc = new RTCPeerConnection();
    window.pc = pc;
    window.dcEvents = [];
    mic.stream.getTracks().forEach((t) => pc.addTrack(t, mic.stream));
    pc.ontrack = () => console.log("remote audio track arrived");
    pc.onconnectionstatechange = () =>
      console.log("pc state " + pc.connectionState);
    const dc = pc.createDataChannel("oai-events");
    window.dc = dc;
    dc.onopen = () => console.log("data channel open");
    dc.onclose = () => console.log("data channel closed");
    dc.onmessage = (e) => {
      let ev;
      try {
        ev = JSON.parse(e.data);
      } catch {
        return;
      }
      window.dcTimes = window.dcTimes || [];
      window.dcTimes.push([ev.type, Date.now()]);
      window.dcEvents.push(
        ev.type === "response.done"
          ? `response.done:${ev.response?.status}`
          : ev.type,
      );
      if (ev.type === "response.done" && ev.response?.status === "cancelled") {
        console.log("saw cancelled reply; sending output_audio_buffer.clear");
        dc.send(JSON.stringify({ type: "output_audio_buffer.clear" }));
      }
    };
    await pc.setLocalDescription(await pc.createOffer());
    await new Promise((r) => {
      if (pc.iceGatheringState === "complete") return r();
      pc.onicegatheringstatechange = () =>
        pc.iceGatheringState === "complete" && r();
      setTimeout(r, 3000);
    });
    return pc.localDescription.sdp;
  });
  log("offer made", offer.length, "bytes");

  // 2. The "server": place the call with our key and the session config.
  // `sdp` and `session` must be plain form fields, not file parts.
  const session = {
    type: "realtime",
    model: MODEL,
    instructions: "You are a test voice. Answer briefly unless told otherwise.",
    audio: {
      input: {
        transcription: { model: "gpt-4o-mini-transcribe" },
        turn_detection: {
          type: "server_vad",
          create_response: false,
          interrupt_response: false,
        },
      },
      output: { voice: "marin" },
    },
  };
  const form = new FormData();
  form.set("sdp", offer);
  form.set("session", JSON.stringify(session));
  const created = await post(`${API}/realtime/calls`, { body: form });
  const answer = await created.text();
  log("create call", created.status);
  if (!created.ok) throw new Error(`create call failed: ${created.status}`);
  callId = created.headers.get("location")?.split("/").pop() ?? null;
  if (!callId) throw new Error("no call id in the Location header");
  results.callIdShape = /^rtc_/.test(callId) ? "rtc_…" : "other";
  await page.evaluate(
    (sdp) => window.pc.setRemoteDescription({ type: "answer", sdp }),
    answer,
  );
  results.mediaConnected = await page
    .waitForFunction(() => window.pc.connectionState === "connected", null, {
      timeout: 15000,
    })
    .then(
      () => true,
      () => false,
    );

  // 3. The sideband.
  const sbEvents = [];
  const waiters = [];
  const agent = PROXY
    ? new (require("https-proxy-agent").HttpsProxyAgent)(PROXY, { ca: CA })
    : undefined;
  ws = new WebSocket(`wss://api.openai.com/v1/realtime?call_id=${callId}`, {
    headers: AUTH,
    ...(agent ? { agent } : {}),
  });
  ws.on("message", (d) => {
    let ev;
    try {
      ev = JSON.parse(d.toString());
    } catch {
      return;
    }
    ev._at = Date.now();
    sbEvents.push(ev);
    if (!/delta$/.test(ev.type))
      log(
        "sideband:",
        ev.type,
        ev.response?.status ?? "",
        ev.error?.message ?? "",
      );
    for (const w of [...waiters])
      if (w.test(ev)) {
        waiters.splice(waiters.indexOf(w), 1);
        w.resolve(ev);
      }
  });
  ws.on("close", (code) => log("sideband closed", code));
  ws.on("error", (e) => log("sideband error", e.message));
  // Resolves with the first matching event after `from` (an index into
  // sbEvents), including any that already arrived; null on timeout.
  const waitFor = (test, ms, from = 0) => {
    const seen = sbEvents.slice(from).find(test);
    if (seen) return Promise.resolve(seen);
    return new Promise((resolve) => {
      const w = { test, resolve };
      waiters.push(w);
      setTimeout(() => {
        const i = waiters.indexOf(w);
        if (i >= 0) {
          waiters.splice(i, 1);
          resolve(null);
        }
      }, ms);
    });
  };
  await new Promise((r, j) => {
    ws.once("open", r);
    ws.once("error", j);
    ws.once("unexpected-response", (_q, res) =>
      j(new Error(`sideband join refused: ${res.statusCode}`)),
    );
  });
  results.sidebandJoined = true;
  log("sideband open");

  // Test D: the user's words reach the sideband as a transcript, and no
  // reply starts by itself.
  const clipSeconds = await page.evaluate(() => window.playQuestion());
  log("question clip", clipSeconds.toFixed(1), "s");
  // Server VAD in headless Chromium heard the start of speech but never
  // the end (2026-12-06 run), so nothing was committed or transcribed.
  // If no end arrives by the clip's length plus 3 s, the server side
  // commits the buffer itself; the result says which ended the turn.
  const stopped = await waitFor(
    (e) => e.type === "input_audio_buffer.speech_stopped",
    Math.ceil(clipSeconds * 1000) + 3000,
  );
  if (stopped) {
    results.userTurnEndedBy = "server VAD";
  } else {
    ws.send(JSON.stringify({ type: "input_audio_buffer.commit" }));
    results.userTurnEndedBy = "script commit (VAD never heard the end)";
    log("sent input_audio_buffer.commit from the sideband");
  }
  const userText = await waitFor(
    (e) => e.type === "conversation.item.input_audio_transcription.completed",
    25000,
  );
  results.userTranscriptOnSideband = userText
    ? userText.transcript
    : "not observed";
  // How long the transcript took after the turn was committed: the server
  // waits TRANSCRIPT_WAIT_MS (4 s, an estimate) before it counts a turn as
  // not caught (server/services/realtime-voice/user-turn-state.ts).
  const committed = sbEvents.find(
    (e) => e.type === "input_audio_buffer.committed",
  );
  results.transcriptMsAfterCommit =
    committed && userText ? userText._at - committed._at : null;
  if (userText) {
    await sleep(2000);
    results.autoReplyStarted = sbEvents.some(
      (e) => e.type === "response.created",
    );
  }

  // Test A: the server starts a long reply, then cancels it.
  const beforeReply = sbEvents.length;
  ws.send(
    JSON.stringify({
      type: "response.create",
      response: {
        instructions:
          "Tell a long, slow story about baking bread. Speak for at least a minute.",
      },
    }),
  );
  const firstDelta = await waitFor(
    (e) => e.type === "response.output_audio_transcript.delta",
    15000,
    beforeReply,
  );
  results.assistantTranscriptOnSideband = !!firstDelta;
  await sleep(1500);
  ws.send(JSON.stringify({ type: "response.cancel" }));
  const done = await waitFor(
    (e) => e.type === "response.done",
    10000,
    beforeReply,
  );
  results.cancelOnSideband = done?.response?.status ?? "no response.done";
  await sleep(2000);
  const dc1 = await page.evaluate(() => window.dcEvents.slice());
  results.phoneSawCancelledReply = dc1.includes("response.done:cancelled");
  results.phoneAudioCleared = dc1.includes("output_audio_buffer.cleared");
  results.phoneSawStoppedAudio = dc1.includes("output_audio_buffer.stopped");

  // Test B: a short reply plays to its end. Does the sideband get
  // output_audio_buffer.stopped (the reply was heard), or only the phone?
  // server/services/realtime-voice/voice-card-state.ts counts a read-back
  // once it is generated (response.done), not once it is heard.
  const beforeShort = sbEvents.length;
  const dcBeforeShort = await page.evaluate(() => window.dcEvents.length);
  ws.send(
    JSON.stringify({
      type: "response.create",
      response: {
        instructions: 'Say exactly this and nothing else: "Two eggs, logged."',
      },
    }),
  );
  const shortDone = await waitFor(
    (e) => e.type === "response.done",
    15000,
    beforeShort,
  );
  results.shortReplyDone = shortDone?.response?.status ?? "no response.done";
  const sbStopped = await waitFor(
    (e) => e.type === "output_audio_buffer.stopped",
    10000,
    beforeShort,
  );
  results.sidebandSawStoppedAudio = !!sbStopped;
  results.sidebandSawStartedAudio = sbEvents
    .slice(beforeShort)
    .some((e) => e.type === "output_audio_buffer.started");
  await page
    .waitForFunction(
      (n) => window.dcEvents.slice(n).includes("output_audio_buffer.stopped"),
      dcBeforeShort,
      { timeout: 10000 },
    )
    .catch(() => undefined);
  const dcShort = await page.evaluate(
    (n) => (window.dcTimes || []).slice(n),
    dcBeforeShort,
  );
  const phoneStopped = dcShort.find(
    ([type]) => type === "output_audio_buffer.stopped",
  );
  results.phoneSawStoppedAfterShortReply = !!phoneStopped;
  results.stoppedMsAfterResponseDone =
    phoneStopped && shortDone ? phoneStopped[1] - shortDone._at : null;

  // Test F: delete the user's turn from the conversation, as the server does
  // for a turn handed off or not caught (user-turn.ts).
  if (committed?.item_id) {
    const beforeDelete = sbEvents.length;
    ws.send(
      JSON.stringify({
        type: "conversation.item.delete",
        item_id: committed.item_id,
      }),
    );
    const deleted = await waitFor(
      (e) => e.type === "conversation.item.deleted" || e.type === "error",
      5000,
      beforeDelete,
    );
    if (!deleted) results.userTurnDelete = "no answer";
    else if (deleted.type === "error") {
      results.userTurnDelete = `error: ${deleted.error?.message ?? "none"}`;
    } else results.userTurnDelete = "deleted";
  } else {
    results.userTurnDelete = "skipped (no committed turn)";
  }

  // Test C: the phone changes the session; does the server see it?
  const beforeUpdate = sbEvents.length;
  await page.evaluate(() =>
    window.dc.send(
      JSON.stringify({
        type: "session.update",
        session: { type: "realtime", instructions: "Changed by the phone." },
      }),
    ),
  );
  const upd = await waitFor(
    (e) => e.type === "session.updated",
    5000,
    beforeUpdate,
  );
  results.phoneSessionUpdateSeenOnSideband = !!upd;
  results.instructionsAfterPhoneUpdate = upd?.session?.instructions ?? null;

  // Test E: hang up from the server.
  const hang = await post(`${API}/realtime/calls/${callId}/hangup`);
  results.hangupStatus = hang.status;
  if (hang.ok) callId = null;
  results.sidebandClosedAfterHangup = await new Promise((r) => {
    if (ws.readyState === WebSocket.CLOSED) return r(true);
    ws.once("close", () => r(true));
    setTimeout(() => r(false), 10000);
  });
  await sleep(2000);
  results.phoneStateAfterHangup = await page.evaluate(
    () => `${window.pc.connectionState}, data channel ${window.dc.readyState}`,
  );
  results.sidebandEventTypes = [...new Set(sbEvents.map((e) => e.type))].sort();
  results.phoneEventTypes = [
    ...new Set(await page.evaluate(() => window.dcEvents)),
  ].sort();
  results.eventsAfterPhoneUpdate = sbEvents
    .slice(beforeUpdate)
    .map((e) => e.type);
} catch (err) {
  log("stopped:", err.message);
  results.error = err.message;
} finally {
  // Never leave a call running until OpenAI times it out.
  if (callId) {
    try {
      const hang = await post(`${API}/realtime/calls/${callId}/hangup`);
      log("cleanup hangup:", hang.status);
    } catch (e) {
      log("cleanup hangup failed:", e.message);
    }
  }
  if (ws && ws.readyState === WebSocket.OPEN) ws.close();
  await browser.close();
}

console.log(JSON.stringify(results, null, 2));
process.exitCode = results.error || results.hangupStatus !== 200 ? 1 : 0;
