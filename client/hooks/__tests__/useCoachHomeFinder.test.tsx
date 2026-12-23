// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { useCoachHomeFinder } from "../useCoachHomeFinder";
import type { FinderAction, FinderItem } from "@shared/schemas/recipe-finder";

const { navigate, make, plan, features, impact } = vi.hoisted(() => ({
  navigate: vi.fn(),
  make: vi.fn(),
  plan: { planUnknown: false, recheckPlan: vi.fn() },
  features: { catalogSave: true, recipeGeneration: true } as Record<
    string,
    boolean
  >,
  impact: vi.fn(),
}));

vi.mock("@react-navigation/native", () => {
  // One object, as React Navigation gives a screen.
  const navigation = { navigate };
  return { useNavigation: () => navigation };
});
vi.mock("@/hooks/usePremiumFeatures", () => ({
  usePremiumFeature: (name: string) => features[name],
}));
vi.mock("@/hooks/usePlanCheck", () => ({ usePlanCheck: () => plan }));
vi.mock("@/hooks/useMakeSuggestionFlow", () => ({
  useMakeSuggestionFlow: () => ({ make, makingId: null }),
}));
vi.mock("@/hooks/useHaptics", () => ({
  useHaptics: () => ({ impact }),
}));

const flowId = "2f1c2f52-7a4e-4a53-9f5e-6f3c1f0f2b11";
const item = (source: "community" | "inspired") =>
  ({ id: 12, source, title: "Soup" }) as unknown as FinderItem;

function setup(sent = true) {
  const send = vi.fn(async (_action: FinderAction, _label: string) => sent);
  const onUpgrade = vi.fn();
  const hook = renderHook(() =>
    // New arrows on every render, as the screen passes them.
    useCoachHomeFinder({
      send: (action, label) => send(action, label),
      onUpgrade: () => onUpgrade(),
    }),
  );
  return { ...hook, send, onUpgrade };
}

describe("useCoachHomeFinder", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    plan.planUnknown = false;
    features.catalogSave = true;
    features.recipeGeneration = true;
  });

  it("sends a tap with its words and taps back once it went", async () => {
    const { result, send } = setup();
    const action = { type: "none_of_these" as const, flowId };
    await act(async () => result.current.finder.onAction(action, "None"));
    expect(send).toHaveBeenCalledWith(action, "None");
    expect(impact).toHaveBeenCalledTimes(1);
  });

  it("stays still when the tap could not go", async () => {
    const { result } = setup(false);
    await act(async () =>
      result.current.finder.onAction({ type: "none_of_these", flowId }, "None"),
    );
    expect(impact).not.toHaveBeenCalled();
  });

  it("locks what the plan does not have, and offers the upgrade", () => {
    features.recipeGeneration = false;
    const { result, onUpgrade } = setup();
    expect(result.current.finder.lockedButtons).toEqual(["generate"]);
    act(() => result.current.finder.onLockedButton("generate"));
    expect(onUpgrade).toHaveBeenCalledTimes(1);
  });

  it("checks an unknown plan before a tap that needs one, with no locks", async () => {
    features.recipeGeneration = false;
    plan.planUnknown = true;
    const { result, send } = setup();
    expect(result.current.finder.lockedButtons).toEqual([]);
    await act(async () =>
      result.current.finder.onAction({ type: "generate", flowId }, "Generate"),
    );
    expect(plan.recheckPlan).toHaveBeenCalledTimes(1);
    expect(send).not.toHaveBeenCalled();
    await act(async () =>
      result.current.finder.onAction({ type: "none_of_these", flowId }, "None"),
    );
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("opens a community recipe; an idea has no page of its own", () => {
    const { result } = setup();
    act(() => result.current.finder.onOpenItem(item("inspired")));
    expect(navigate).not.toHaveBeenCalled();
    act(() => result.current.finder.onOpenItem(item("community")));
    expect(navigate).toHaveBeenCalledWith("FeaturedRecipeDetail", {
      recipeId: 12,
      recipeType: "community",
    });
  });

  it("makes an idea, and retires its list when the ideas expired", () => {
    const { result } = setup();
    act(() => result.current.finder.onMakeItem?.(item("inspired"), flowId));
    expect(make).toHaveBeenCalledWith(12, expect.any(Function));
    act(() => (make.mock.calls[0][1] as () => void)());
    expect(result.current.finder.expiredFlowIds?.has(flowId)).toBe(true);
  });

  it("keeps one object while nothing changed, so rows are not redrawn", () => {
    const { result, rerender } = setup();
    const first = result.current;
    rerender();
    expect(result.current.finder).toBe(first.finder);
    expect(result.current.adjustChoices).toBe(first.adjustChoices);
  });
});
