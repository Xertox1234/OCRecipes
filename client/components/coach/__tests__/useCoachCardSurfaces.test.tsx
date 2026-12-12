// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { AccessibilityInfo, Keyboard } from "react-native";
import { useCoachCardSurfaces } from "../useCoachCardSurfaces";
import type { CoachBlock } from "@shared/schemas/coach-blocks";

// The shared react-native mock has no Keyboard; opening a card puts it away.
vi.mock("react-native", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  Keyboard: { dismiss: vi.fn() },
}));

const haptics = { selection: vi.fn() };
vi.mock("@/hooks/useHaptics", () => ({ useHaptics: () => haptics }));

const day: CoachBlock = {
  type: "day_progress",
  date: "2026-12-11",
  snapshot: {
    totals: { calories: 900, protein: 40, carbs: 100, fat: 30 },
    goals: { calories: 2000, protein: 150, carbs: 250, fat: 67 },
  },
};
const plan: CoachBlock = { type: "meal_plan_card", title: "Week", days: [] };

describe("useCoachCardSurfaces", () => {
  beforeEach(() => {
    vi.spyOn(AccessibilityInfo, "announceForAccessibility");
    vi.mocked(Keyboard.dismiss).mockClear();
  });

  it("pins a living card, says so, and unpins it on a second tap", () => {
    const { result } = renderHook(() => useCoachCardSurfaces(7));
    act(() => result.current.surfaces.onTogglePin(3, 0, day));
    expect(result.current.pinned?.key).toBe("3-0");
    expect(AccessibilityInfo.announceForAccessibility).toHaveBeenLastCalledWith(
      "Pinned above the message box",
    );

    act(() => result.current.surfaces.onTogglePin(3, 0, day));
    expect(result.current.pinned).toBeNull();
    expect(AccessibilityInfo.announceForAccessibility).toHaveBeenLastCalledWith(
      "Unpinned",
    );
  });

  it("never pins a card that is not living", () => {
    const { result } = renderHook(() => useCoachCardSurfaces(7));
    act(() => result.current.surfaces.onTogglePin(3, 0, plan));
    expect(result.current.pinned).toBeNull();
  });

  it("pins nothing before the conversation exists", () => {
    const { result } = renderHook(() => useCoachCardSurfaces(null));
    act(() => result.current.surfaces.onTogglePin(3, 0, day));
    expect(result.current.pinned).toBeNull();
  });

  it("drops the pin when the conversation changes", () => {
    const { result, rerender } = renderHook(
      ({ id }: { id: number | null }) => useCoachCardSurfaces(id),
      { initialProps: { id: 7 as number | null } },
    );
    act(() => result.current.surfaces.onTogglePin(3, 0, day));
    expect(result.current.pinned).not.toBeNull();
    rerender({ id: 8 });
    expect(result.current.pinned).toBeNull();
  });

  it("holds the card to open, puts the keyboard away and presents the sheet", () => {
    const { result } = renderHook(() => useCoachCardSurfaces(7));
    const present = vi.fn();
    result.current.sheetRef.current = {
      present,
    } as unknown as NonNullable<typeof result.current.sheetRef.current>;
    act(() => result.current.surfaces.onOpen(3, 1, plan));
    expect(result.current.sheetTarget).toEqual({
      block: plan,
      messageId: 3,
      blockIndex: 1,
    });
    expect(Keyboard.dismiss).toHaveBeenCalled();
    expect(present).toHaveBeenCalledTimes(1);

    // Opening the same card again presents it again.
    act(() => result.current.surfaces.onOpen(3, 1, plan));
    expect(present).toHaveBeenCalledTimes(2);
  });

  it("opens the pinned card in the sheet", () => {
    const { result } = renderHook(() => useCoachCardSurfaces(7));
    const present = vi.fn();
    result.current.sheetRef.current = {
      present,
    } as unknown as NonNullable<typeof result.current.sheetRef.current>;
    act(() => result.current.surfaces.onTogglePin(3, 0, day));
    act(() => result.current.openPinned());
    expect(result.current.sheetTarget?.block).toBe(day);
    expect(present).toHaveBeenCalledTimes(1);
  });

  it("unpins from the strip, and says so", () => {
    const { result } = renderHook(() => useCoachCardSurfaces(7));
    act(() => result.current.surfaces.onTogglePin(3, 0, day));
    act(() => result.current.unpin());
    expect(result.current.pinned).toBeNull();
    expect(AccessibilityInfo.announceForAccessibility).toHaveBeenLastCalledWith(
      "Unpinned",
    );
  });

  it("says nothing when a conversation change drops the pin", () => {
    const { result, rerender } = renderHook(
      ({ id }: { id: number | null }) => useCoachCardSurfaces(id),
      { initialProps: { id: 7 as number | null } },
    );
    act(() => result.current.surfaces.onTogglePin(3, 0, day));
    vi.mocked(AccessibilityInfo.announceForAccessibility).mockClear();
    rerender({ id: 8 });
    expect(AccessibilityInfo.announceForAccessibility).not.toHaveBeenCalled();
  });

  // Every message row gets this object: a new one on each pin would redraw
  // them all, so only the rows whose pinned card changed redraw.
  it("keeps the same surfaces object across renders and pins", () => {
    const { result, rerender } = renderHook(() => useCoachCardSurfaces(7));
    const first = result.current.surfaces;
    rerender();
    act(() => result.current.surfaces.onTogglePin(3, 0, day));
    expect(result.current.surfaces).toBe(first);
  });
});
