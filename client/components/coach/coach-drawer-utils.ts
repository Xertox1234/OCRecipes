/**
 * The Coach v2 side menu (Phase 2, PR 2): the app's areas, reached from the
 * chat now that the tab bar is gone. Today, Plan and Grocery open full height
 * over the chat (Phase 4, step 10); the side chats open above everything;
 * library screens open inside the Coach stack, so back returns to the chat;
 * the rest open in their own tab, with a Coach button to return.
 */
import type { ComponentProps } from "react";
import type { Feather } from "@expo/vector-icons";

type FeatherName = ComponentProps<typeof Feather>["name"];

export type DrawerTarget =
  | { kind: "view"; view: "day" | "week" | "grocery" | "search" | "calendar" }
  | { kind: "chat"; screen: "RecipeBrowser" | "Pantry" }
  | { kind: "root"; screen: "AllConversations" }
  | { kind: "tab"; tab: "HomeTab"; screen: "Home" }
  | { kind: "tab"; tab: "MealPlanTab"; screen: "FamilyProfiles" }
  | {
      kind: "tab";
      tab: "ProfileTab";
      screen: "WeeklyReports" | "Profile" | "Settings";
    };

export type DrawerArea = {
  key: string;
  label: string;
  /** Not drawn since the menu is words only. */
  icon: FeatherName;
  target: DrawerTarget;
  /** About the person, not an area: below the line. */
  personal?: true;
};

export const DRAWER_AREAS: readonly DrawerArea[] = [
  {
    key: "search",
    label: "Search the chat",
    icon: "search",
    target: { kind: "view", view: "search" },
  },
  {
    // The month, to go back to a day. Not Plan's icon, which is the week.
    key: "calendar",
    label: "Calendar",
    icon: "grid",
    target: { kind: "view", view: "calendar" },
  },
  {
    key: "sideChats",
    label: "Side chats",
    icon: "message-square",
    target: { kind: "root", screen: "AllConversations" },
  },
  {
    key: "today",
    label: "Today",
    icon: "sun",
    target: { kind: "view", view: "day" },
  },
  {
    // The day opens over the chat, so this is the way to Home's scanners and
    // quick log: Free has no "+" button.
    key: "scan",
    label: "Scan & log",
    icon: "maximize",
    target: { kind: "tab", tab: "HomeTab", screen: "Home" },
  },
  {
    key: "recipes",
    label: "Recipes",
    icon: "book-open",
    target: { kind: "chat", screen: "RecipeBrowser" },
  },
  {
    key: "plan",
    label: "Plan",
    icon: "calendar",
    target: { kind: "view", view: "week" },
  },
  {
    key: "grocery",
    label: "Grocery",
    icon: "shopping-cart",
    target: { kind: "view", view: "grocery" },
  },
  {
    key: "pantry",
    label: "Pantry",
    icon: "archive",
    target: { kind: "chat", screen: "Pantry" },
  },
  {
    key: "family",
    label: "Family",
    icon: "users",
    target: { kind: "tab", tab: "MealPlanTab", screen: "FamilyProfiles" },
  },
  {
    key: "progress",
    label: "Progress",
    icon: "trending-up",
    target: { kind: "tab", tab: "ProfileTab", screen: "WeeklyReports" },
  },
  {
    // Cookbooks, saved items, scan history, the photo and the colours.
    key: "you",
    label: "You",
    icon: "user",
    personal: true,
    target: { kind: "tab", tab: "ProfileTab", screen: "Profile" },
  },
  {
    key: "settings",
    label: "Settings",
    icon: "settings",
    personal: true,
    target: { kind: "tab", tab: "ProfileTab", screen: "Settings" },
  },
];

/** How far the finger can slip to the left on a run before it means "none". */
const RUN_AWAY = 64;
const PAGE_SCALE = 0.92;
const PAGE_RADIUS = 28;

/** The row at `y`, or null above, below and on the divider. */
export function rowUnder(
  y: number,
  rows: { top: number; height: number }[],
): number | null {
  "worklet";
  const i = rows.findIndex((r) => y >= r.top && y < r.top + r.height);
  return i < 0 ? null : i;
}

/**
 * The row a finger run marks: none once the finger is off the words. Their
 * list starts `inset` down, under the status bar. A row isn't laid out again
 * when that changes, so its own place leaves it out.
 */
export function markedRow(
  at: { x: number; y: number; translationX: number },
  rows: { top: number; height: number }[],
  width: number,
  inset: number,
): number | null {
  "worklet";
  if (at.x < 0 || at.x > width || at.translationX < -RUN_AWAY) return null;
  return rowUnder(at.y - inset, rows);
}

/**
 * Where the page stands: over the whole screen at 0, beside the words at 1.
 * It shrinks from its left edge, so `x` is where that edge is.
 */
export function pagePlace(
  progress: number,
  width: number,
): { x: number; scale: number; radius: number } {
  "worklet";
  return {
    x: progress * width,
    scale: 1 - progress * (1 - PAGE_SCALE),
    radius: progress * PAGE_RADIUS,
  };
}

/** How far a drag has the page: only toward closing, never past shut. */
export function drawerOffset(translationX: number, width: number): number {
  "worklet";
  return Math.max(Math.min(translationX, 0), -width);
}

/** A drag closes the menu past a third of its width, or on a quick fling. */
export function shouldCloseDrawer(
  translationX: number,
  velocityX: number,
  width: number,
): boolean {
  "worklet";
  return translationX < -width / 3 || velocityX < -600;
}
