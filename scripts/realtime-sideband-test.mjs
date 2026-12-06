// V3 realtime voice: the server-side sideband test (spec
// docs/superpowers/specs/2026-12-03-coach-realtime-voice-design.md, §2).
//
// A headless Chromium stands in for the phone, with a spoken question as its
// microphone. The script places a call with our API key, joins it over the
// sideband, checks the user's transcript, starts and cancels a reply, sends a
// session.update from the "phone", then hangs up. It prints what it saw.
// Costs a few cents (one short TTS clip, about a minute of realtime audio).
//
// Needs a network that carries WebSockets and WebRTC media. Claude cloud
// sessions do not (2026-12-06): placing and hanging up a call passed there,
// the join and the audio did not.
//
// Run on a laptop:
//   npm i --no-save playwright@1.63.0 && npx playwright install chromium   # once
//   OPENAI_API_KEY=sk-... node scripts/realtime-sideband-test.mjs
// Behind an HTTPS proxy that adds the key itself, leave OPENAI_API_KEY unset.
import { createRequire } from "node:module";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";

const require = createRequire(import.meta.url);
const { ProxyAgent, fetch, FormData } = require("undici");
const WebSocket = require("ws");
const loadPlaywright = () => {
  try {
    return require("playwright");
  } catch {
    // Claude cloud containers keep Playwright outside the project.
    return createRequire("/opt/node22.orig/lib/node_modules/")("playwright");
  }
};
const { chromium } = loadPlaywright();

const DIR = fs.mkdtempSync(path.join(os.tmpdir(), "rt-sideband-"));
const MODEL = "gpt-realtime-2.1-mini";
const AUTH = {
  Authorization: `Bearer ${process.env.OPENAI_API_KEY ?? "proxy-injected"}`,
};
const PROXY = process.env.HTTPS_PROXY;
const CA = fs.existsSync("/root/.ccr/ca-bundle.crt")
  ? fs.readFileSync("/root/.ccr/ca-bundle.crt")
  : undefined;
const dispatcher = PROXY
  ? new ProxyAgent({ uri: PROXY, requestTls: { ca: CA } })
  : undefined;
const t0 = Date.now();
const log = (...a) =>
  console.log(`[${((Date.now() - t0) / 1000).toFixed(1)}s]`, ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = {};

// 0. A short spoken question, as a 48 kHz WAV for Chromium's fake microphone.
const wav = path.join(DIR, "question.wav");
{
  const r = await fetch("https://api.openai.com/v1/audio/speech", {
    method: "POST",
    dispatcher,
    headers: { ...AUTH, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: "gpt-4o-mini-tts",
      voice: "alloy",
      input: "What is a good snack before a morning run?",
      response_format: "wav",
    }),
  });
  if (!r.ok) throw new Error(`speech ${r.status}: ${await r.text()}`);
  const raw = path.join(DIR, "raw.wav");
  fs.writeFileSync(raw, Buffer.from(await r.arrayBuffer()));
  // four seconds of silence first, so the call is up before the question starts
  execFileSync("ffmpeg", [
    "-y",
    "-loglevel",
    "error",
    "-f",
    "lavfi",
    "-t",
    "4",
    "-i",
    "anullsrc=r=48000:cl=mono",
    "-i",
    raw,
    "-filter_complex",
    "[1:a]aresample=48000,aformat=channel_layouts=mono[q];[0:a][q]concat=n=2:v=0:a=1,apad=pad_dur=20",
    "-ar",
    "48000",
    "-ac",
    "1",
    wav,
  ]);
  log("made spoken question");
}

// 1. The "phone": headless Chromium with the WAV as its microphone.
const browser = await chromium.launch({
  args: [
    "--use-fake-ui-for-media-stream",
    "--use-fake-device-for-media-stream",
    `--use-file-for-fake-audio-capture=${wav}%noloop`,
    "--autoplay-policy=no-user-gesture-required",
  ],
});
const page = await browser.newPage();
page.on("console", (m) => log("phone:", m.text()));
await page.route("https://phone.test/", (r) =>
  r.fulfill({ contentType: "text/html", body: "<p>phone</p>" }),
);
await page.goto("https://phone.test/");
const offer = await page.evaluate(async () => {
  const pc = new RTCPeerConnection();
  window.pc = pc;
  window.dcEvents = [];
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  stream.getTracks().forEach((t) => pc.addTrack(t, stream));
  pc.ontrack = () => console.log("remote audio track arrived");
  pc.onconnectionstatechange = () =>
    console.log("pc state " + pc.connectionState);
  const dc = pc.createDataChannel("oai-events");
  window.dc = dc;
  dc.onopen = () => console.log("data channel open");
  dc.onclose = () => console.log("data channel closed");
  dc.onmessage = (e) => {
    const ev = JSON.parse(e.data);
    window.dcEvents.push(ev.type);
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
const created = await fetch("https://api.openai.com/v1/realtime/calls", {
  method: "POST",
  dispatcher,
  headers: AUTH,
  body: form,
});
const answer = await created.text();
const location = created.headers.get("location");
log("create call", created.status, "location", location);
if (!created.ok) throw new Error(answer);
const callId = location.split("/").pop();
results.callIdShape = /^rtc_/.test(callId) ? "rtc_…" : callId.slice(0, 4) + "…";
await page.evaluate(
  (sdp) => window.pc.setRemoteDescription({ type: "answer", sdp }),
  answer,
);

const connected = await page
  .waitForFunction(() => window.pc.connectionState === "connected", null, {
    timeout: 15000,
  })
  .then(
    () => true,
    () => false,
  );
results.mediaConnected = connected;

// 3. The sideband.
const sbEvents = [];
const waiters = [];
const ws = new WebSocket(`wss://api.openai.com/v1/realtime?call_id=${callId}`, {
  headers: AUTH,
  ...(PROXY
    ? {
        agent: new (require("https-proxy-agent").HttpsProxyAgent)(PROXY, {
          ca: CA,
        }),
      }
    : {}),
});
ws.on("message", (d) => {
  const ev = JSON.parse(d.toString());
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
ws.on("close", (code, reason) =>
  log("sideband closed", code, reason.toString()),
);
ws.on("error", (e) => log("sideband error", e.message));
const waitFor = (test, ms) =>
  new Promise((resolve) => {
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
try {
  await new Promise((r, j) => {
    ws.once("open", r);
    ws.once("error", j);
    ws.once("unexpected-response", (_q, res) => {
      let b = "";
      res.on("data", (c) => (b += c));
      res.on("end", () =>
        j(new Error(`sideband join refused: ${res.statusCode} ${b}`)),
      );
    });
  });
} catch (err) {
  // Don't leave the call running until OpenAI times it out.
  const hang = await fetch(
    `https://api.openai.com/v1/realtime/calls/${callId}/hangup`,
    {
      method: "POST",
      dispatcher,
      headers: AUTH,
    },
  );
  log("join failed; hung up the call:", hang.status);
  await browser.close();
  throw err;
}
results.sidebandJoined = true;
log("sideband open");

// Test D: the user's words reach the sideband as a transcript, and no reply starts.
const userText = await waitFor(
  (e) => e.type === "conversation.item.input_audio_transcription.completed",
  25000,
);
results.userTranscriptOnSideband = userText ? userText.transcript : null;
await sleep(2000);
results.autoReplyStarted = sbEvents.some((e) => e.type === "response.created");

// Test A: the server starts a long reply, then cancels it.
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
);
results.assistantTranscriptOnSideband = !!firstDelta;
await sleep(1500);
ws.send(JSON.stringify({ type: "response.cancel" }));
const done = await waitFor((e) => e.type === "response.done", 10000);
results.cancelOnSideband = done?.response?.status ?? "no response.done";
await sleep(2000);
const dc1 = await page.evaluate(() => window.dcEvents.slice());
results.phoneSawCancelledReply = dc1.includes("response.done");
results.phoneAudioCleared = dc1.includes("output_audio_buffer.cleared");
results.phoneSawStoppedAudio = dc1.includes("output_audio_buffer.stopped");

// Test C: the phone changes the session; does the server see it?
const before = sbEvents.length;
await page.evaluate(() =>
  window.dc.send(
    JSON.stringify({
      type: "session.update",
      session: { type: "realtime", instructions: "Changed by the phone." },
    }),
  ),
);
const upd = await waitFor((e) => e.type === "session.updated", 5000);
results.phoneSessionUpdateSeenOnSideband = !!upd;
results.instructionsAfterPhoneUpdate = upd?.session?.instructions ?? null;

// Test E: hang up from the server.
const hang = await fetch(
  `https://api.openai.com/v1/realtime/calls/${callId}/hangup`,
  {
    method: "POST",
    dispatcher,
    headers: AUTH,
  },
);
results.hangupStatus = hang.status;
const closed = await new Promise((r) => {
  if (ws.readyState === 3) return r(true);
  ws.once("close", () => r(true));
  setTimeout(() => r(false), 10000);
});
results.sidebandClosedAfterHangup = closed;
await sleep(2000);
results.phoneStateAfterHangup = await page.evaluate(
  () => `${window.pc.connectionState}, data channel ${window.dc.readyState}`,
);
results.sidebandEventTypes = [...new Set(sbEvents.map((e) => e.type))].sort();
results.phoneEventTypes = [
  ...new Set(await page.evaluate(() => window.dcEvents)),
].sort();
results.eventsAfterPhoneUpdate = sbEvents.slice(before).map((e) => e.type);

await browser.close();
if (ws.readyState === 1) ws.close();
console.log(JSON.stringify(results, null, 2));
process.exit(0);
