import { ExpoSpeechRecognitionModule } from "expo-speech-recognition";

import { setMicLive } from "@/lib/mic-live";

/**
 * Who has the microphone. The phone has one recogniser, and its events reach
 * every mounted hook (Quick Log stays mounted behind other tabs, and sends a
 * final result off to be parsed). Only the listener that started the session
 * takes them.
 */
export interface SpeechListener {
  /** Another listener takes the microphone. */
  lost: () => void;
}
let owner: SpeechListener | null = null;

// The session the phone has open, until it says "end".
let session: { aborted: boolean } | null = null;
const waitingForEnd = new Set<() => void>();
/** The phone answers an abort well within this. */
const END_WAIT_MS = 500;

// Who is waiting for it, in order: the last one that still wants it gets it.
const claims: (() => boolean)[] = [];

// Set once an on-device dictation fails for a reason other than silence or our
// own cancel (on iOS a missing model shows up as "not-allowed"), or Android
// says its speech files are missing. From then on dictation uses the phone's
// normal speech service, until a download reports success here, or the app
// starts again.
let deviceFailed = false;
export const onDeviceFailed = () => deviceFailed;
export const setOnDeviceFailed = (failed: boolean) => {
  deviceFailed = failed;
};

export const hasMicrophone = (me: SpeechListener) => owner === me;

/** The phone said "end". Every hook hears it, so it may be called twice. */
export function sessionEnded(): void {
  session = null;
  waitingForEnd.forEach((done) => done());
  waitingForEnd.clear();
}

/** Once per session: each abort is answered with an "end" of its own. */
export function abortSession(): void {
  if (!session || session.aborted) return;
  const aborted = session;
  aborted.aborted = true;
  // Nobody may be mounted to hear the end.
  setTimeout(() => {
    if (session === aborted) sessionEnded();
  }, END_WAIT_MS);
  ExpoSpeechRecognitionModule.abort();
}

/**
 * Closes the open session before another starts: iOS sends the old one's
 * "end" after the new one's "start", which would end the new one here while
 * the phone keeps recording.
 */
async function closeSession(): Promise<void> {
  while (session) {
    const ended = new Promise<void>((resolve) => waitingForEnd.add(resolve));
    abortSession();
    await ended;
  }
}

/**
 * Takes the microphone for `me`. True: call start() now, with no wait
 * between. False: it was withdrawn, or another asked for it meanwhile.
 */
export async function claimMicrophone(
  me: SpeechListener,
  stillWanted: () => boolean,
): Promise<boolean> {
  claims.push(stillWanted);
  if (owner !== me) owner?.lost();
  await closeSession();
  const at = claims.indexOf(stillWanted);
  const outbid = claims.slice(at + 1).some((wanted) => wanted());
  claims.splice(at, 1);
  if (outbid || !stillWanted()) return false;
  owner = me;
  session = { aborted: false };
  return true;
}

/** `me` is gone: nobody has the microphone. */
export function releaseMicrophone(me: SpeechListener): void {
  if (owner !== me) return;
  setMicLive(false);
  owner = null;
}
