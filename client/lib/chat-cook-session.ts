/**
 * The recipe being cooked in the Coach chat: which one, which step, and its
 * timers. Kept outside React, so a ticking timer redraws only what shows it,
 * and on the phone, so closing the app does not lose the place.
 *
 * Not useCookSession: that is the photo-of-your-ingredients feature.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useSyncExternalStore } from "react";
import { z } from "zod";

import {
  splitFinished,
  startCookTimer,
  toggleCookTimer,
  type CookTimer,
} from "@/lib/chat-cook-timers";
import type { StepTimer } from "@/lib/cook-mode-utils";
import { logger } from "@/lib/logger";

const KEY = "@ocrecipes/chat_cook";
/** Older than this, it is not the meal being cooked any more. */
const KEEP_MS = 24 * 60 * 60 * 1000;

const timerName = { id: z.string(), label: z.string(), stepNumber: z.number() };
const sessionSchema = z.object({
  recipeId: z.number(),
  recipeType: z.enum(["community", "mealPlan"]),
  title: z.string(),
  /** Picked on the recipe card; null: the recipe's own amounts. */
  servings: z.number().positive().nullable(),
  /** Index into the recipe's cookCards. */
  card: z.number().int().min(0),
  timers: z.array(
    z.union([
      z.object({ ...timerName, endsAt: z.number() }),
      z.object({ ...timerName, leftMs: z.number() }),
    ]),
  ),
  /** When it was last touched. */
  at: z.number(),
});
const chatCookSavedSchema = z.object({
  owner: z.string(),
  session: sessionSchema,
});

export type ChatCookSession = z.infer<typeof sessionSchema>;
export type ChatCookRecipe = Pick<
  ChatCookSession,
  "recipeId" | "recipeType" | "title" | "servings"
>;

let session: ChatCookSession | null = null;
// Saved inside the blob, so a phone shared by two accounts never shows one
// person the other's recipe. Null: nobody is signed in, nothing is written.
let owner: string | null = null;
// Counts what was done here, so a slow read of the disk cannot undo it.
let changes = 0;
// The step is over the chat, not docked. Not saved: a restart comes back docked.
let stepOpen = false;
let starts = 0;
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((listener) => listener());

export function getChatCook(): ChatCookSession | null {
  return session;
}

export function subscribeChatCook(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useChatCook(): ChatCookSession | null {
  return useSyncExternalStore(subscribeChatCook, getChatCook);
}

export const isCookStepOpen = (): boolean => stepOpen;

export function useCookStepOpen(): boolean {
  return useSyncExternalStore(subscribeChatCook, isCookStepOpen);
}

export function setCookStepOpen(open: boolean): void {
  if (open === stepOpen) return;
  stepOpen = open;
  tell();
}

// Set by a start from a recipe's own page, which is still over the chat then.
let fromPage = false;
export const markCookFromPage = (): void => {
  fromPage = true;
};
/** True once per such a start. */
export function takeCookFromPage(): boolean {
  const was = fromPage;
  fromPage = false;
  return was;
}

/** How often "Start cooking" was used, to tell a new start from an open step. */
export const cookStarts = (): number => starts;

function show(next: ChatCookSession | null): void {
  if (next === session) return;
  session = next;
  if (next === null) stepOpen = false;
  tell();
}

function save(next: ChatCookSession | null): void {
  changes++;
  show(next);
  if (owner === null) return;
  const write =
    next === null
      ? AsyncStorage.removeItem(KEY)
      : AsyncStorage.setItem(KEY, JSON.stringify({ owner, session: next }));
  write.catch((err: unknown) =>
    logger.warn("Failed to save the recipe being cooked", err),
  );
}

function change(now: number, patch: Partial<ChatCookSession>): void {
  if (session) save({ ...session, ...patch, at: now });
}

const isCurrent = (cooking: ChatCookSession, now: number): boolean =>
  now - cooking.at < KEEP_MS;

function parseSaved(
  raw: string | null,
  userId: string,
  now: number,
): ChatCookSession | null {
  if (!raw) return null;
  try {
    const saved = chatCookSavedSchema.safeParse(JSON.parse(raw));
    if (!saved.success || saved.data.owner !== userId) return null;
    return isCurrent(saved.data.session, now) ? saved.data.session : null;
  } catch {
    return null;
  }
}

/** Reads what this person was cooking. Call when they become the user. */
export async function initChatCook(
  userId: string,
  now = Date.now(),
): Promise<void> {
  if (owner !== userId || (session && !isCurrent(session, now))) show(null);
  owner = userId;
  const before = changes;
  const raw = await AsyncStorage.getItem(KEY).catch(() => null);
  // Someone else signed in, or cooking was started or ended, while it was read.
  if (owner !== userId || session !== null || changes !== before) return;
  show(parseSaved(raw, userId, now));
}

/** Opens a recipe at its step; the one being cooked today stays where it was. */
export function startChatCook(recipe: ChatCookRecipe, now = Date.now()): void {
  starts++;
  stepOpen = true;
  if (
    session?.recipeId === recipe.recipeId &&
    session.recipeType === recipe.recipeType &&
    isCurrent(session, now)
  ) {
    if (recipe.servings !== null) change(now, { servings: recipe.servings });
    else tell();
    return;
  }
  save({ ...recipe, card: 0, timers: [], at: now });
}

export function setCookCard(card: number, now = Date.now()): void {
  change(now, { card });
}

/** A tap on a step's timer: start it, pause it or carry on. */
export function tapCookTimer(
  id: string,
  timer: StepTimer,
  stepNumber: number,
  now = Date.now(),
): void {
  if (!session) return;
  const { timers } = session;
  change(now, {
    timers: timers.some((t) => t.id === id)
      ? timers.map((t) => (t.id === id ? toggleCookTimer(t, now) : t))
      : [...timers, startCookTimer(id, timer, stepNumber, now)],
  });
}

export function cancelCookTimer(id: string, now = Date.now()): void {
  if (!session) return;
  change(now, { timers: session.timers.filter((t) => t.id !== id) });
}

/** The timers that have ended, each handed over once. */
export function takeFinishedTimers(now = Date.now()): CookTimer[] {
  if (!session || !isCurrent(session, now)) return [];
  const { finished, left } = splitFinished(session.timers, now);
  if (finished.length > 0) change(now, { timers: left });
  return finished;
}

export function endChatCook(): void {
  save(null);
}

/**
 * Sign-out sweep (clearDurableLocalState). Never throws; false when the disk
 * clear failed.
 */
export async function clearChatCook(): Promise<boolean> {
  owner = null;
  changes++;
  show(null);
  try {
    await AsyncStorage.removeItem(KEY);
    return true;
  } catch {
    return false;
  }
}
