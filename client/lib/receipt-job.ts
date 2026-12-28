import { useSyncExternalStore } from "react";
import type { ReceiptAnalysisResult } from "@shared/schemas/receipt";

import { ApiError, isDuplicateInFlight } from "@/lib/api-error";
import {
  dropJob,
  hasJob,
  onJobsCleared,
  receiptTopic,
  sayJob,
  settleJob,
  startJob,
} from "@/lib/jobs";
import { deletePictures, keepPictures } from "@/lib/left-pictures";
import { scanReceipt } from "@/lib/receipt-scan";
import { reportError } from "@/lib/reporter";

/*
 * Reading a receipt, kept outside its page: closing the page while it reads
 * doesn't lose it. The pictures and what was read stay until the page that
 * showed them closes, the pill is put away, or the person signs out.
 *
 * One at a time, because the server refuses a second one: it waits its turn,
 * also without its page.
 */

export interface ReceiptJob {
  /**
   * `waiting`: another receipt is being read first. `stopped`: the person was
   * done before the reading was.
   */
  state: "waiting" | "reading" | "ready" | "failed" | "stopped";
  result: ReceiptAnalysisResult | null;
  /** It failed because the server is still reading another one. */
  busy: boolean;
}

interface Kept {
  photoUris: readonly string[];
  receipt: ReceiptJob;
  /** Its id in the list of jobs. */
  job: string;
  stop: AbortController;
  /** How many pages have it, in front or under another. */
  pages: number;
}

/** By topic. */
const kept = new Map<string, Kept>();
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((listener) => listener());

const isReading = () =>
  [...kept.values()].some((one) => one.receipt.state === "reading");

function set(one: Kept, receipt: Partial<ReceiptJob>): void {
  one.receipt = { ...one.receipt, ...receipt };
  tell();
}

const targetOf = (photoUris: readonly string[]) =>
  ({ kind: "receipt", photoUris: [...photoUris] }) as const;

/** Its job in the list: it waits until `readNext` gets to it. */
function queue(photoUris: readonly string[]): string {
  const id = receiptTopic(photoUris);
  return startJob({
    kind: "receipt",
    topic: id,
    words: "Your receipt is next",
    target: targetOf(photoUris),
    // The page under the one in front may still show it.
    forget: () => {
      if (!kept.get(id)?.pages) end(id);
    },
  });
}

function read(one: Kept): void {
  const { photoUris, job, stop } = one;
  const target = targetOf(photoUris);
  sayJob(job, "Reading your receipt");
  set(one, { state: "reading" });

  const land = (over: Partial<ReceiptJob>) => {
    // Stopped, or the person signed out meanwhile.
    if (stop.signal.aborted) return;
    settleJob(job, {
      state: over.result ? "ready" : "failed",
      words: over.result
        ? "Your receipt is ready"
        : "Couldn't read your receipt",
      target,
    });
    set(one, over);
    readNext();
  };

  void (async () => {
    try {
      const result = await scanReceipt(photoUris, stop.signal);
      land({ state: "ready", result });
    } catch (err) {
      if (!stop.signal.aborted && !isRefusal(err))
        reportError(err, "receipt scan");
      land({ state: "failed", busy: isDuplicateInFlight(err) });
    }
  })();
}

/** The server said no, such as over the month's limit: nothing is broken. */
const isRefusal = (err: unknown) =>
  err instanceof ApiError &&
  err.status !== undefined &&
  err.status >= 400 &&
  err.status < 500;

function readNext(): void {
  if (isReading()) return;
  const next = [...kept.values()].find(
    (one) => one.receipt.state === "waiting",
  );
  if (next) read(next);
}

/** Stops it if it is running, and deletes the pictures. */
function end(id: string): void {
  const one = kept.get(id);
  if (!one) return;
  kept.delete(id);
  one.stop.abort();
  dropJob(one.job);
  deletePictures(one.photoUris);
  tell();
}

// The person signs out: also those a page still shows, which are no longer in
// the list of jobs.
onJobsCleared(() => [...kept.keys()].forEach(end));

/**
 * A page about this receipt is there: reads it, unless it is being read or was
 * read already. Returns what to do when the page closes. One that waits or is
 * being read goes on, and so does one that ended before anyone saw it: the
 * pill has it.
 */
export function holdReceipt(photoUris: readonly string[]): () => void {
  const id = receiptTopic(photoUris);
  let one = kept.get(id);
  if (one) {
    one.pages += 1;
  } else {
    one = {
      photoUris,
      receipt: { state: "waiting", result: null, busy: false },
      job: queue(photoUris),
      stop: new AbortController(),
      pages: 1,
    };
    kept.set(id, one);
    keepPictures(photoUris);
    tell();
    readNext();
  }
  const mine = one;
  return () => {
    if (kept.get(id) !== mine) return;
    mine.pages -= 1;
    if (mine.pages === 0 && !hasJob(mine.job)) end(id);
  };
}

/** Reads the same pictures again. */
export function retryReceipt(photoUris: readonly string[]): void {
  const one = kept.get(receiptTopic(photoUris));
  if (one?.receipt.state !== "failed" && one?.receipt.state !== "stopped")
    return;
  one.job = queue(photoUris);
  one.stop = new AbortController();
  set(one, { state: "waiting", busy: false });
  readNext();
}

/**
 * The person is done with it: they added the list. Were it still being read, or
 * read after its page closed, its pill would offer them the same food again.
 */
export function stopReceipt(photoUris: readonly string[]): void {
  const id = receiptTopic(photoUris);
  const one = kept.get(id);
  if (!one) return;
  if (one.pages === 0) {
    end(id);
  } else if (
    one.receipt.state === "reading" ||
    one.receipt.state === "waiting"
  ) {
    one.stop.abort();
    dropJob(one.job);
    set(one, { state: "stopped" });
  }
  readNext();
}

export function useReceiptJob(photoUris: readonly string[]): ReceiptJob | null {
  const id = receiptTopic(photoUris);
  return useSyncExternalStore(subscribe, () => kept.get(id)?.receipt ?? null);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
