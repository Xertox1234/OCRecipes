// @vitest-environment jsdom
import React, { type ComponentProps } from "react";
import { screen, fireEvent } from "@testing-library/react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { FadeInUp } from "react-native-reanimated";
import { themeFor } from "@/constants/accents";
import { chatBlockEntrance } from "@/constants/animations";
import { renderComponent } from "../../../../../test/utils/render-component";
import { reactProps } from "../../../../../test/utils/react-props";
import QuickReplies from "../QuickReplies";
import type { QuickReplies as QuickRepliesType } from "@shared/schemas/coach-blocks";

const { mockSelection } = vi.hoisted(() => ({ mockSelection: vi.fn() }));

const { captured, accent } = vi.hoisted(() => ({
  captured: {} as Record<string, unknown>,
  accent: { id: "orange" as "orange" | "lemon" | "black" },
}));
vi.mock("@/hooks/useTheme", async () => {
  const { themeFor } = await import("@/constants/accents");
  return { useTheme: () => ({ theme: themeFor("light", accent.id) }) };
});
vi.mock("@/components/PressableScale", async () => {
  const { Pressable } = await import("react-native");
  return {
    PressableScale: (p: ComponentProps<typeof Pressable>) => {
      captured[p.accessibilityLabel ?? ""] = p.style;
      return <Pressable {...p} />;
    },
  };
});

vi.mock("@/hooks/useHaptics", () => ({
  useHaptics: () => ({
    impact: vi.fn(),
    notification: vi.fn(),
    selection: mockSelection,
  }),
}));

const block: QuickRepliesType = {
  type: "quick_replies",
  options: [
    { label: "Yes please", message: "Yes, show me more" },
    { label: "Not now", message: "Maybe later" },
  ],
};

describe("QuickReplies", () => {
  it("draws a line per option", () => {
    renderComponent(<QuickReplies block={block} />);
    expect(screen.getByText("Yes please")).toBeTruthy();
    expect(screen.getByText("Not now")).toBeTruthy();
  });

  it("calls onSelect with the option message and blockKey", () => {
    const onSelect = vi.fn();
    renderComponent(
      <QuickReplies block={block} onSelect={onSelect} blockKey="qk-7" />,
    );
    fireEvent.click(screen.getByLabelText("Yes please"));
    expect(onSelect).toHaveBeenCalledWith("Yes, show me more", "qk-7");
  });

  // The quick reply's send is a programmatic (string) send, which stays
  // silent, so this tick is the moment's one buzz.
  it("ticks once per tap", () => {
    mockSelection.mockClear();
    const onSelect = vi.fn();
    renderComponent(
      <QuickReplies block={block} onSelect={onSelect} blockKey="qk-7" />,
    );

    fireEvent.click(screen.getByLabelText("Not now"));

    expect(mockSelection).toHaveBeenCalledOnce();
    expect(onSelect).toHaveBeenCalledOnce();
  });

  it("renders nothing once used (used branch)", () => {
    const { container } = renderComponent(<QuickReplies block={block} used />);
    expect(container.querySelector('[aria-label="Yes please"]')).toBeNull();
  });
});

describe("QuickReplies — look", () => {
  const style = (label: string) =>
    Object.assign({}, ...[captured[label]].flat(3).filter(Boolean)) as Record<
      string,
      unknown
    >;

  it("is plain words in your colour, nothing around them", () => {
    accent.id = "orange";
    renderComponent(<QuickReplies block={block} />);
    const words = screen.getByText("Yes please");
    expect(words.style.fontSize).toBe("16px");
    const probe = document.createElement("i");
    probe.style.color = themeFor("light", "orange").link;
    expect(words.style.color).toBe(probe.style.color);
    expect(style("Yes please").minHeight).toBeGreaterThanOrEqual(44);
    // "No" is narrower than a fingertip.
    expect(style("Yes please").minWidth).toBeGreaterThanOrEqual(44);
    expect(style("Yes please").backgroundColor).toBeUndefined();
    expect(style("Yes please").borderWidth).toBeUndefined();
  });

  it.each(["lemon", "black"] as const)(
    "has an outline in %s, where your colour is the text's",
    (id) => {
      accent.id = id;
      renderComponent(<QuickReplies block={block} />);
      expect(style("Yes please")).toMatchObject({ borderWidth: 1.5 });
      expect(style("Yes please").borderColor).toBeTruthy();
      expect(style("Yes please").backgroundColor).toBeUndefined();
    },
  );

  it("wraps instead of scrolling sideways", () => {
    accent.id = "orange";
    const { container } = renderComponent(<QuickReplies block={block} />);
    for (const n of container.querySelectorAll("*"))
      expect(Object.keys(reactProps(n))).not.toContain("horizontal");
  });
});

describe("QuickReplies — entrance", () => {
  afterEach(() => vi.restoreAllMocks());

  function spyDelay() {
    return vi.spyOn(
      FadeInUp as unknown as { delay: (ms: number) => unknown },
      "delay",
    );
  }

  // The chips arrive one after another, the first on the row's own beat.
  it("staggers the chips from the row's entry delay", () => {
    const delay = spyDelay();
    renderComponent(
      <QuickReplies block={block} animateEntry entryDelayMs={90} />,
    );
    expect(delay.mock.calls.map((c) => c[0])).toEqual([
      90,
      90 + chatBlockEntrance.staggerMs,
    ]);
  });

  it("does not animate by default", () => {
    const delay = spyDelay();
    renderComponent(<QuickReplies block={block} />);
    expect(delay).not.toHaveBeenCalled();
    expect(screen.getByText("Not now")).toBeTruthy();
  });
});
