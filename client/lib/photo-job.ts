import AsyncStorage from "@react-native-async-storage/async-storage";
import { deleteAsync } from "expo-file-system/legacy";
import { useSyncExternalStore } from "react";

import type { PhotoIntent } from "@shared/constants/preparation";
import { ErrorCode } from "@shared/constants/error-codes";
import { ApiError } from "@/lib/api-error";
import {
  dropJob,
  hasJob,
  onJobsCleared,
  settleJob,
  startJob,
} from "@/lib/jobs";
import { logger } from "@/lib/logger";
import {
  uploadPhotoForAnalysis,
  type PhotoAnalysisResponse,
} from "@/lib/photo-upload";
import { tokenStorage } from "@/lib/token-storage";

/*
 * Reading a food photo, kept outside its page: closing the page while it reads
 * doesn't lose it. One per picture. The picture and what was read stay until
 * the page that showed them closes, the pill is put away, or the person signs
 * out. In memory, but the pictures are files: their names are written down, so
 * the next start deletes those of an app that was closed in the middle.
 */

const LEFT_KEY = "@ocrecipes/photo_jobs";
/** The server forgets a reading after this long (`SESSION_TIMEOUT` there). */
const ASK_FOR_MS = 30 * 60 * 1000;

export interface PhotoJob {
  intent: PhotoIntent;
  /** The server's whole answer, once it is there. */
  result: PhotoAnalysisResponse | null;
  /** Fixed words for what went wrong. */
  error: string | null;
  /** Reading this same picture again can't work. */
  retake: boolean;
  /** Until when the server can still refine it. */
  askUntil: number;
}

interface Kept {
  photo: PhotoJob;
  /** Its id in the list of jobs. */
  job: string;
  stop: AbortController;
  /** How many pages have it, in front or under another. */
  pages: number;
}

const kept = new Map<string, Kept>();
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((listener) => listener());

export const photoTopic = (imageUri: string) => `photo:${imageUri}`;

/**
 * User-safe copy for a failed analysis. Never err.message: uploadPhotoForAnalysis
 * throws "Upload failed: <status>", "Invalid response from server", "Not
 * authenticated" and native/network text. Branches on the codes
 * /api/photos/analyze emits; the two session-limit codes are string literals
 * from server/storage/sessions.ts, not ErrorCode members.
 */
function analysisErrorMessage(err: unknown): string {
  if (err instanceof ApiError) {
    switch (err.code) {
      case ErrorCode.LIMIT_REACHED:
        return "You've reached today's scan limit. Try again tomorrow, or upgrade for unlimited scans.";
      case ErrorCode.RATE_LIMITED:
        return "Too many requests. Please wait a moment and try again.";
      case ErrorCode.IMAGE_TOO_LARGE:
        return "This photo is too large to analyze. Please try another.";
      case "SESSION_LIMIT_REACHED":
      case "USER_SESSION_LIMIT":
        return "Too many scans in progress. Please wait a moment and try again.";
    }
  }
  return "Couldn't analyze this photo. Please try again.";
}

const isTooLarge = (err: unknown) =>
  err instanceof ApiError && err.code === ErrorCode.IMAGE_TOO_LARGE;

/** Whose session it is. Undefined: it can't be read, so it may be anyone's. */
const session = () => tokenStorage.get().catch(() => undefined);

/** Starts reading. `pages`: those that have it already. */
function read(imageUri: string, intent: PhotoIntent, pages: number): void {
  const stop = new AbortController();
  const target = { kind: "photo", imageUri, intent } as const;
  const job = startJob({
    kind: "photo",
    topic: photoTopic(imageUri),
    words: "Reading your photo",
    target,
    // The page under the one in front may still show it.
    forget: () => {
      if (!kept.get(imageUri)?.pages) end(imageUri);
    },
  });
  const photo: PhotoJob = {
    intent,
    result: null,
    error: null,
    retake: false,
    askUntil: Date.now() + ASK_FOR_MS,
  };
  const mine: Kept = { photo, job, stop, pages };
  kept.set(imageUri, mine);
  writeDown();
  tell();

  const land = async (
    token: string | null | undefined,
    over: Partial<PhotoJob>,
  ) => {
    const now = await session();
    // Stopped, or read again, or picked for something else meanwhile.
    if (kept.get(imageUri) !== mine) return;
    if (now !== token || now === undefined) {
      if (now !== undefined || mine.pages === 0) return end(imageUri);
      // A page waits for it: say that it failed, and nothing of what was read.
      over = { error: analysisErrorMessage(null) };
    }
    mine.photo = { ...photo, ...over };
    settleJob(job, {
      state: over.result ? "ready" : "failed",
      words: !over.result
        ? "Couldn't read your photo"
        : intent === "log"
          ? "Your meal is ready to log"
          : "Your photo is ready",
      target,
    });
    tell();
  };

  void (async () => {
    const token = await session();
    try {
      const result = await uploadPhotoForAnalysis(
        imageUri,
        intent,
        stop.signal,
      );
      await land(token, { result });
    } catch (err) {
      await land(token, {
        error: analysisErrorMessage(err),
        retake: isTooLarge(err),
      });
    }
  })();
}

/** Stops it if it is running, and deletes the picture. */
function end(imageUri: string): void {
  const one = kept.get(imageUri);
  if (!one) return;
  kept.delete(imageUri);
  one.stop.abort();
  dropJob(one.job);
  remove(imageUri);
  writeDown();
  tell();
}

// The person signs out: also those a page still shows, which are no longer in
// the list of jobs.
onJobsCleared(() => [...kept.keys()].forEach(end));

function remove(imageUri: string): void {
  // Best effort: one already gone is fine.
  deleteAsync(imageUri, { idempotent: true }).catch(() => {});
}

/**
 * A page about this picture is there: reads it, unless it is being read or was
 * read already. Returns what to do when the page closes. One still being read
 * goes on, and so does one that ended before anyone saw it: the pill has it.
 */
export function holdPhoto(imageUri: string, intent: PhotoIntent): () => void {
  const old = kept.get(imageUri);
  if (old?.photo.intent === intent) {
    old.pages += 1;
  } else {
    // Picked for something else: the same picture, so it is not deleted.
    old?.stop.abort();
    read(imageUri, intent, 1);
  }
  return () => {
    const one = kept.get(imageUri);
    if (!one || one.photo.intent !== intent) return;
    one.pages -= 1;
    if (one.pages === 0 && !hasJob(one.job)) end(imageUri);
  };
}

/** Reads the same picture again, for the pages that have it. */
export function retryPhoto(imageUri: string): void {
  const one = kept.get(imageUri);
  if (one?.photo.error) read(imageUri, one.photo.intent, one.pages);
}

/** Whether the server would still take an answer to a question about it. */
export function canStillAsk(photo: PhotoJob | null): boolean {
  return !!photo?.result?.sessionId && Date.now() < photo.askUntil;
}

export function usePhotoJob(imageUri: string): PhotoJob | null {
  return useSyncExternalStore(
    subscribe,
    () => kept.get(imageUri)?.photo ?? null,
  );
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** One after the other, so an older list never lands on a newer one. */
let writing: Promise<void> = Promise.resolve();

function writeDown(): void {
  writing = writing.then(async () => {
    try {
      await AsyncStorage.setItem(LEFT_KEY, JSON.stringify([...kept.keys()]));
    } catch (err) {
      logger.warn("Could not write down the pictures being read", err);
    }
  });
}

/** At start: the pictures of an app that was closed in the middle. */
export async function deleteLeftPictures(): Promise<void> {
  writing = writing.then(async () => {
    try {
      const saved: unknown = JSON.parse(
        (await AsyncStorage.getItem(LEFT_KEY)) ?? "[]",
      );
      if (!Array.isArray(saved)) return;
      saved
        .filter((uri): uri is string => typeof uri === "string")
        .filter((uri) => !kept.has(uri))
        .forEach(remove);
    } catch (err) {
      logger.warn("Could not delete the pictures left behind", err);
    }
  });
  writeDown();
  await writing;
}
