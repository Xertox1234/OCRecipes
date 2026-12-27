/**
 * Rings for a cooking timer while the app is closed or the phone is locked:
 * one phone notification set for the moment each running timer ends. No
 * server. Whatever changes the timers (pause, cancel, done, sign-out), the
 * phone's list is brought back in line with them.
 *
 * Never asks for permission: the cook card does (CookRingNote).
 */
import * as Notifications from "expo-notifications";

import {
  getChatCook,
  subscribeChatCook,
  type ChatCookSession,
} from "@/lib/chat-cook-session";
import { logger } from "@/lib/logger";

export const COOK_TIMER_CHANNEL = "cook-timers";
const RING_TYPE = "cook-timer";
/** Marks ours among the phone's scheduled notifications (Coach reminders). */
const PREFIX = "cook-timer:";

interface CookRing {
  /** Its end is part of it, so a timer carried on is a new ring. */
  identifier: string;
  endsAt: number;
  title: string;
  body: string;
}

function ringsFor(cook: ChatCookSession | null): CookRing[] {
  if (!cook) return [];
  return cook.timers.flatMap((t) =>
    "endsAt" in t
      ? [
          {
            identifier: `${PREFIX}${cook.recipeType}-${cook.recipeId}:${t.id}:${t.endsAt}`,
            endsAt: t.endsAt,
            title: `Timer done: ${t.label}`,
            body: `${cook.title}, step ${t.stepNumber}`,
          },
        ]
      : [],
  );
}

/** One the phone refuses must not cost the others; a later pass tries again. */
async function attempt(step: Promise<unknown>): Promise<void> {
  try {
    await step;
  } catch (err) {
    logger.error("Failed to change a cooking timer's notification", err);
  }
}

async function matchPhone(): Promise<void> {
  const { status } = await Notifications.getPermissionsAsync();
  const onPhone = (await Notifications.getAllScheduledNotificationsAsync())
    .map((n) => n.identifier)
    .filter((id) => id.startsWith(PREFIX));
  // Read after the waits, so it is what the timers are now.
  const rings = ringsFor(getChatCook());
  // One that has ended but was not called out yet stays: Android can be late.
  for (const id of onPhone) {
    if (!rings.some((r) => r.identifier === id)) {
      await attempt(Notifications.cancelScheduledNotificationAsync(id));
    }
  }
  if (status !== "granted") return;
  for (const { identifier, endsAt, title, body } of rings) {
    if (endsAt <= Date.now() || onPhone.includes(identifier)) continue;
    await attempt(
      Notifications.scheduleNotificationAsync({
        identifier,
        content: {
          title,
          body,
          sound: true,
          // 0: the chat itself, not one of its conversations (linking.ts).
          data: { type: RING_TYPE, url: "ocrecipes://chat/0" },
        },
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.DATE,
          date: endsAt,
          channelId: COOK_TIMER_CHANNEL,
        },
      }),
    );
  }
}

// One pass at a time. A change during a pass runs another after it, which
// takes away what the first one set for a timer that is gone.
let stale = false;
let passes: Promise<void> | null = null;

async function run(): Promise<void> {
  while (stale) {
    stale = false;
    try {
      await matchPhone();
    } catch (err) {
      logger.error("Failed to read the phone's notifications", err);
    }
  }
  passes = null;
}

/**
 * Timer changes are followed by themselves. Call it for what else can part the
 * phone from the timers: the permission, a clear of every notification, and
 * the app being away (killed mid-change, or allowed in the phone's settings).
 */
export function syncCookTimerRings(): Promise<void> {
  stale = true;
  passes ??= run();
  return passes;
}

/** Follows the timers from here on. Call once, at module scope in App.tsx. */
export function startCookTimerRings(): void {
  // Not at once: until the chat has read the saved recipe there are no timers
  // here, and the rings already set for them must stay.
  let last = "";
  subscribeChatCook(() => {
    const next = ringsFor(getChatCook())
      .map((r) => r.identifier)
      .join();
    if (next === last) return;
    last = next;
    void syncCookTimerRings();
  });
}

// How many mounted alarms (CoachCookAlarm) say a finished timer in the app.
let speakers = 0;

/** While held, a ring that arrives with the app open stays hidden. */
export function sayTimersInApp(): () => void {
  speakers++;
  return () => {
    speakers--;
  };
}

/** A timer's ring that nothing in the open app would say. */
export const ringsWhileOpen = (
  data: Record<string, unknown> | undefined,
): boolean => data?.type === RING_TYPE && speakers === 0;
