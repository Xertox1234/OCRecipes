// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { AccessibilityInfo } from "react-native";
import { useCoachCardSurfaces } from "../useCoachCardSurfaces";
import type { CoachBlock } from "@shared/schemas/coach-blocks";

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
  });

  it("pins a living card, says so, and unpins it on a second tap", () => {
    const { result } = renderHook(() => useCoachCardSurfaces(7));
    act(() => result.current.surfaces.onTogglePin(3, 0, day));
    expect(result.current.pinned?.key).toBe("3-0");
    expect(result.current.surfaces.pinnedKey).toBe("3-0");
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

  it("holds the card to open in the sheet, and lets it go on close", () => {
    const { result } = renderHook(() => useCoachCardSurfaces(7));
    act(() => result.current.surfaces.onOpen(3, 1, plan));
    expect(result.current.sheetTarget).toEqual({
      block: plan,
      messageId: 3,
      blockIndex: 1,
    });
    act(() => result.current.onSheetDismissed());
    expect(result.current.sheetTarget).toBeNull();
  });

  it("opens the pinned card in the sheet", () => {
    const { result } = renderHook(() => useCoachCardSurfaces(7));
    act(() => result.current.surfaces.onTogglePin(3, 0, day));
    act(() => result.current.openPinned());
    expect(result.current.sheetTarget?.block).toBe(day);
  });

  it("keeps the same surfaces object while nothing changes", () => {
    const { result, rerender } = renderHook(() => useCoachCardSurfaces(7));
    const first = result.current.surfaces;
    rerender();
    expect(result.current.surfaces).toBe(first);
  });
});
