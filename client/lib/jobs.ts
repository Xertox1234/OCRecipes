import { useSyncExternalStore } from "react";

import type { PhotoIntent } from "@shared/constants/preparation";

/*
 * What the app is working on, kept outside the pages, so closing a page
 * doesn't lose its job. `JobPill` shows the one that matters most.
 *
 * In memory only, and emptied on every sign-out (`clearDurableLocalState`):
 * the next person must see no job of the last one.
 */

/** What a tap on a finished job opens. */
export type JobTarget =
  | { kind: "reply"; conversationId: number }
  | { kind: "recipe"; recipeId: number }
  | { kind: "draft" }
  | { kind: "saved" }
  | { kind: "photo"; imageUri: string; intent: PhotoIntent }
  | { kind: "receipt"; photoUris: readonly string[] };

/** What the job of answering in one conversation is about. */
export const replyTopic = (conversationId: number) => `reply:${conversationId}`;

/** Which receipt it is: the same pictures are the same receipt. */
export const receiptTopic = (photoUris: readonly string[]) =>
  `receipt:${photoUris.join("\n")}`;

export type JobKind = "reply" | "recipe" | "draft" | "photo" | "receipt";

export interface Job {
  id: string;
  kind: JobKind;
  /**
   * What the job is about, such as one conversation. A new job takes the place
   * of an old one about the same thing, and a page in front can watch it.
   */
  topic?: string;
  state: "running" | "ready" | "failed";
  words: string;
  target?: JobTarget;
}

interface Kept extends Job {
  cancel?: () => void;
  forget?: () => void;
  /** Its end has been felt and said. */
  told: boolean;
  /** Swiped away while it ran: back when it ends. */
  putAway: boolean;
}

let jobs: readonly Kept[] = [];
let made = 0;
/** Topics whose page is in front, and how many pages say so. */
const watched = new Map<string, number>();
/** What there is to show, oldest change first. */
let away: readonly Job[] = [];
let covers = 0;
const listeners = new Set<() => void>();

const isWatched = (job: Job) =>
  job.topic !== undefined && watched.has(job.topic);

function change(next: readonly Kept[]): void {
  jobs = next;
  away = next.filter((job) => !job.putAway && !isWatched(job));
  tell();
}

function tell(): void {
  listeners.forEach((listener) => listener());
}

export function startJob({
  cancel,
  forget,
  ...job
}: Pick<Job, "kind" | "words" | "topic" | "target"> & {
  /** Stops the work. Called only when the person signs out. */
  cancel?: () => void;
  /**
   * It had ended and nobody will open it: put away, or the person signed out.
   * For what it made that is kept nowhere else.
   */
  forget?: () => void;
}): string {
  const id = `${job.kind}-${++made}`;
  change([
    ...jobs.filter((old) => !job.topic || old.topic !== job.topic),
    {
      ...job,
      id,
      state: "running",
      cancel,
      forget,
      told: false,
      putAway: false,
    },
  ]);
  return id;
}

/** A running job is at something else now. Put away, it stays away. */
export function sayJob(id: string, words: string): void {
  change(
    jobs.map((job) =>
      job.id === id && job.state === "running" ? { ...job, words } : job,
    ),
  );
}

/** The job is over. Says nothing if its page is in front: that shows it. */
export function settleJob(
  id: string,
  end: Pick<Job, "words" | "target"> & { state: "ready" | "failed" },
): void {
  const job = jobs.find((one) => one.id === id);
  if (!job) return;
  const rest = jobs.filter((one) => one !== job);
  change(isWatched(job) ? rest : [...rest, { ...job, ...end, putAway: false }]);
}

export function dropJobs(gone: (job: Job) => boolean): void {
  if (jobs.some(gone)) change(jobs.filter((job) => !gone(job)));
}

/** It runs, or it ended and has not been seen. */
export function hasJob(id: string): boolean {
  return jobs.some((job) => job.id === id);
}

export function dropJob(id: string): void {
  dropJobs((job) => job.id === id);
}

/**
 * Swiped off the pill. What it made stays where it is kept; what is kept
 * nowhere else goes (`forget`).
 */
export function putAway(id: string): void {
  const ended = jobs.find((job) => job.id === id && job.state !== "running");
  change(
    jobs.flatMap((job) => {
      if (job.id !== id) return [job];
      return job.state === "running" ? [{ ...job, putAway: true }] : [];
    }),
  );
  ended?.forget?.();
}

/**
 * The page about `topic` is in front: its job stays off the pill, and one that
 * had ended is seen now. Returns the way to leave.
 */
export function watchTopic(topic: string): () => void {
  watched.set(topic, (watched.get(topic) ?? 0) + 1);
  change(jobs.filter((job) => job.topic !== topic || job.state === "running"));
  let here = true;
  return () => {
    if (!here) return;
    here = false;
    const left = (watched.get(topic) ?? 1) - 1;
    if (left > 0) watched.set(topic, left);
    else watched.delete(topic);
    change(jobs);
  };
}

/**
 * Every job that ended since the last look: for one haptic and one spoken
 * message, also for those behind the one the pill shows.
 */
export function takeNews(): readonly Job[] {
  const news = jobs.filter((job) => job.state !== "running" && !job.told);
  news.forEach((job) => (job.told = true));
  return news;
}

/**
 * Something with a pill of its own lies over the pages, so theirs goes.
 * Returns the way to uncover them.
 */
export function coverPages(): () => void {
  covers += 1;
  tell();
  return () => {
    covers -= 1;
    tell();
  };
}

export function usePagesCovered(): boolean {
  return useSyncExternalStore(subscribe, () => covers > 0);
}

const cleaners = new Set<() => void>();

/**
 * For what a job made that outlives its place in the list, such as a result a
 * page still shows: `clean` runs with every `clearJobs`. The other way round,
 * signing out would have to load the code of every kind of job.
 */
export function onJobsCleared(clean: () => void): void {
  cleaners.add(clean);
}

export function clearJobs(): void {
  const all = jobs;
  change([]);
  all.forEach((job) =>
    job.state === "running" ? job.cancel?.() : job.forget?.(),
  );
  cleaners.forEach((clean) => clean());
}

const RANK = { ready: 2, failed: 1, running: 0 } as const;

/** What the pill shows, and how many more are waiting. */
export function pillFor(
  list: readonly Job[],
): { job: Job; more: number } | null {
  let top: Job | null = null;
  for (const job of list)
    if (!top || RANK[job.state] >= RANK[top.state]) top = job;
  return top && { job: top, more: list.length - 1 };
}

/** The jobs there are to show: not one whose page is in front. */
export function getJobs(): readonly Job[] {
  return away;
}

export function useJobs(): readonly Job[] {
  return useSyncExternalStore(subscribe, getJobs);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
