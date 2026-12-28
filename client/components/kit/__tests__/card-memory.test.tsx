// @vitest-environment jsdom
import React from "react";
import { act, renderHook } from "@testing-library/react";

import { clearCardMemory, useCardOpen } from "../card-memory";

type Start = Parameters<typeof useCardOpen>[1];
const mount = (key: string | undefined, start: Start = "row") =>
  renderHook(() => useCardOpen(key, start));
type Mounted = ReturnType<typeof mount>;
const press = (card: Mounted, id?: string) =>
  act(() =>
    card.result.current.press(id ? { type: "part", id } : { type: "row" }),
  );
const see = (card: Mounted, id: string) =>
  act(() => card.result.current.see(id));

beforeEach(clearCardMemory);

describe("useCardOpen", () => {
  it("keeps the open part and what was seen, after the row left the list", () => {
    const first = mount("5-0");
    press(first, "items");
    see(first, "items");
    first.unmount();
    const { open } = mount("5-0").result.current;
    expect(open).toMatchObject({
      rowOpen: true,
      partId: "items",
      seen: ["items"],
    });
  });

  it("stays closed by hand, and still knows what was seen", () => {
    const first = mount("5-0", { part: "items" });
    see(first, "items");
    press(first);
    first.unmount();
    // The start is for the first time only: what the user did wins.
    const { open } = mount("5-0", { part: "items" }).result.current;
    expect(open).toMatchObject({
      rowOpen: false,
      partId: null,
      seen: ["items"],
    });
  });

  it("starts as a row, at its headings, or at a part", () => {
    const at = (start: Start) => {
      const { rowOpen, partId } = mount(undefined, start).result.current.open;
      return [rowOpen, partId];
    };
    expect(at("row")).toEqual([false, null]);
    expect(at("headings")).toEqual([true, null]);
    expect(at({ part: "b" })).toEqual([true, "b"]);
  });

  it("keeps a card's own choices", () => {
    const first = mount("5-0");
    act(() => first.result.current.pick("servings", 4));
    first.unmount();
    expect(mount("5-0").result.current.open.picked.servings).toBe(4);
  });

  it("holds two changes made at once", () => {
    const card = mount("5-0", { part: "a" });
    act(() => {
      card.result.current.see("a");
      card.result.current.press({ type: "part", id: "b" });
      card.result.current.pick("servings", 2);
    });
    expect(card.result.current.open).toEqual({
      rowOpen: true,
      partId: "b",
      seen: ["a"],
      picked: { servings: 2 },
    });
  });

  it("is shared by two parts of one card, without either losing a change", () => {
    const row = mount("5-0");
    const body = mount("5-0");
    press(row, "servings");
    act(() => body.result.current.pick("servings", 4));
    see(row, "servings");
    row.unmount();
    expect(mount("5-0").result.current.open).toEqual({
      rowOpen: true,
      partId: "servings",
      seen: ["servings"],
      picked: { servings: 4 },
    });
  });

  it("was touched only by a press on this mount", () => {
    const first = mount("5-0");
    see(first, "a");
    expect(first.result.current.touched).toBe(false);
    press(first);
    expect(first.result.current.touched).toBe(true);
    first.unmount();
    expect(mount("5-0").result.current.touched).toBe(false);
  });

  it("keeps cards apart, and nothing without a key", () => {
    press(mount("5-0"));
    expect(mount("5-1").result.current.open.rowOpen).toBe(false);
    const loose = mount(undefined);
    press(loose);
    expect(loose.result.current.open.rowOpen).toBe(true);
    loose.unmount();
    expect(mount(undefined).result.current.open.rowOpen).toBe(false);
  });

  it("forgets everything at sign-out", () => {
    const first = mount("5-0");
    press(first);
    first.unmount();
    clearCardMemory();
    expect(mount("5-0").result.current.open.rowOpen).toBe(false);
  });
});
