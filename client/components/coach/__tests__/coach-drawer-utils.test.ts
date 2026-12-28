import { describe, expect, it } from "vitest";

import {
  DRAWER_AREAS,
  drawerOffset,
  pagePlace,
  rowUnder,
  shouldCloseDrawer,
} from "../coach-drawer-utils";

describe("DRAWER_AREAS", () => {
  it("lists the app's areas in order, with Settings last", () => {
    expect(DRAWER_AREAS.map((a) => a.label)).toEqual([
      "Search the chat",
      "Calendar",
      "Side chats",
      "Today",
      "Scan & log",
      "Recipes",
      "Plan",
      "Grocery",
      "Pantry",
      "Family",
      "Progress",
      "You",
      "Settings",
    ]);
  });

  it("opens library screens inside the Coach so back returns to the chat", () => {
    const inChat = DRAWER_AREAS.filter((a) => a.target.kind === "chat").map(
      (a) => a.key,
    );
    expect(inChat).toEqual(["recipes", "pantry"]);
  });

  it("opens search, the calendar, the day, the week and the list over the chat, not in a tab", () => {
    const views = DRAWER_AREAS.flatMap((a) =>
      a.target.kind === "view" ? [[a.key, a.target.view]] : [],
    );
    expect(views).toEqual([
      ["search", "search"],
      ["calendar", "calendar"],
      ["today", "day"],
      ["plan", "week"],
      ["grocery", "grocery"],
    ]);
  });

  // Free has no "+" button, and the tab bar is gone.
  it("still leads to Home, where scanning and quick log are", () => {
    expect(DRAWER_AREAS.find((a) => a.key === "scan")?.target).toEqual({
      kind: "tab",
      tab: "HomeTab",
      screen: "Home",
    });
  });

  it("gives every area an icon of its own", () => {
    const icons = DRAWER_AREAS.map((a) => a.icon);
    expect(new Set(icons).size).toBe(icons.length);
  });

  it("gives every area a unique key", () => {
    const keys = DRAWER_AREAS.map((a) => a.key);
    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe("drawerOffset", () => {
  it("only follows a drag toward closing", () => {
    expect(drawerOffset(-40, 300)).toBe(-40);
    expect(drawerOffset(30, 300)).toBe(0);
    expect(drawerOffset(-500, 300)).toBe(-300);
  });
});

describe("shouldCloseDrawer", () => {
  it("closes past a third of the width", () => {
    expect(shouldCloseDrawer(-110, 0, 300)).toBe(true);
    expect(shouldCloseDrawer(-60, 0, 300)).toBe(false);
  });

  it("closes on a quick fling even when short", () => {
    expect(shouldCloseDrawer(-30, -900, 300)).toBe(true);
    expect(shouldCloseDrawer(-30, 900, 300)).toBe(false);
  });
});

describe("pagePlace", () => {
  it("fills the screen while the menu is shut", () => {
    expect(pagePlace(0, 300)).toEqual({ x: 0, scale: 1, radius: 0 });
  });

  it("stands beside the words, a little smaller, while it is open", () => {
    expect(pagePlace(1, 300)).toEqual({ x: 300, scale: 0.92, radius: 28 });
  });

  it("is on its way in between", () => {
    expect(pagePlace(0.5, 300)).toEqual({ x: 150, scale: 0.96, radius: 14 });
  });
});

describe("rowUnder", () => {
  // The divider lies between the second and the third.
  const rows = [
    { top: 100, height: 48 },
    { top: 148, height: 48 },
    { top: 213, height: 48 },
  ];

  it("gives the row a finger is on, one row at a line between two", () => {
    expect(rowUnder(100, rows)).toBe(0);
    expect(rowUnder(148, rows)).toBe(1);
    expect(rowUnder(260, rows)).toBe(2);
  });

  it("gives none above, below or on the divider", () => {
    expect(rowUnder(99, rows)).toBeNull();
    expect(rowUnder(204, rows)).toBeNull();
    expect(rowUnder(261, rows)).toBeNull();
  });
});
