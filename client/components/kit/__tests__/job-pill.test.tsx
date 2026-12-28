// @vitest-environment jsdom
import React from "react";
import { fireEvent, screen } from "@testing-library/react";

import { renderComponent } from "../../../../test/utils/render-component";
import type { Job } from "@/lib/jobs";
import { JobPill } from "../JobPill";

/** Every shared value made, kept from one render to the next as on a phone. */
const values = vi.hoisted(() => [] as { get: () => unknown }[]);
vi.mock("react-native-reanimated", async (original) => {
  const { useState } = await import("react");
  const real = await original<typeof import("react-native-reanimated")>();
  return {
    ...real,
    useSharedValue: (init: never) =>
      useState(() => {
        const value = real.useSharedValue(init);
        values.push(value);
        return value;
      })[0],
  };
});
type Pan = {
  onUpdate: (e: object) => void;
  onDeactivate: (e: object) => void;
};
const pan = vi.hoisted(() => ({ last: null as Pan | null }));
vi.mock("react-native-gesture-handler", async (original) => ({
  ...(await original<object>()),
  usePanGesture: (config: Pan) => {
    pan.last = config;
    return {};
  },
}));

/** The props the pill's button was given. */
type Pressed = {
  accessibilityActions?: object[];
  onAccessibilityAction?: (e: object) => void;
};
const pressed = vi.hoisted(() => ({ last: null as Pressed | null }));
vi.mock("react-native", async (original) => {
  const { createElement } = await import("react");
  const real = await original<typeof import("react-native")>();
  return {
    ...real,
    Pressable: (props: object) => {
      pressed.last = props;
      return createElement(real.Pressable, props);
    },
  };
});

const job = (more: Partial<Job> = {}): Job => ({
  id: "recipe-1",
  kind: "recipe",
  state: "ready",
  words: "Your recipe is ready",
  target: { kind: "recipe", recipeId: 7 },
  ...more,
});

function show(shown: Job, more = 0) {
  const onOpen = vi.fn();
  const onPutAway = vi.fn();
  renderComponent(
    <JobPill job={shown} more={more} onOpen={onOpen} onPutAway={onPutAway} />,
  );
  return { onOpen, onPutAway };
}

describe("JobPill", () => {
  it("opens what is ready", () => {
    const { onOpen } = show(job());
    fireEvent.click(
      screen.getByRole("button", { name: "Your recipe is ready" }),
    );
    expect(onOpen).toHaveBeenCalledOnce();
  });

  it("says how many more are waiting", () => {
    show(job(), 1);
    screen.getByText("and 1 more");
    screen.getByRole("button", { name: "Your recipe is ready, and 1 more" });
  });

  it("is no button while there is nothing to open", () => {
    show(
      job({ state: "running", words: "Making your recipe", target: undefined }),
    );
    screen.getByText("Making your recipe");
    expect(screen.getByLabelText("Making your recipe")).toHaveProperty(
      "disabled",
      true,
    );
  });

  it("goes with a tap when it failed and leads nowhere", () => {
    const { onOpen, onPutAway } = show(
      job({ state: "failed", words: "Too many requests", target: undefined }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Too many requests" }));
    expect(onPutAway).toHaveBeenCalledOnce();
    expect(onOpen).not.toHaveBeenCalled();
  });

  it("is back in its place when its job ends just after it was swiped away", () => {
    values.length = 0;
    const onPutAway = vi.fn();
    const pill = (state: Job["state"]) => (
      <JobPill
        job={job({ state })}
        more={0}
        onOpen={vi.fn()}
        onPutAway={onPutAway}
      />
    );
    const { rerender } = renderComponent(pill("running"));
    pan.last?.onDeactivate({ translationY: -60, velocityY: 0 });
    expect(onPutAway).toHaveBeenCalledOnce();
    const lift = values.find((value) => value.get() === -120);
    expect(lift).toBeDefined();
    rerender(pill("ready"));
    expect(lift?.get()).toBe(0);
  });

  it.each([
    ["far enough", { translationY: -23, velocityY: 0 }, 1],
    ["fast enough", { translationY: -10, velocityY: -501 }, 1],
    ["neither", { translationY: -22, velocityY: -500 }, 0],
    ["taken over", { translationY: -60, velocityY: 0, canceled: true }, 0],
  ])("swiped up %s", (_how, end, times) => {
    const { onPutAway } = show(job());
    pan.last?.onDeactivate({ canceled: false, ...end });
    expect(onPutAway).toHaveBeenCalledTimes(times);
  });

  it("can be put away with a screen reader", () => {
    const { onPutAway } = show(job());
    const act = pressed.last?.onAccessibilityAction;
    act?.({ nativeEvent: { actionName: "other" } });
    expect(onPutAway).not.toHaveBeenCalled();
    act?.({ nativeEvent: { actionName: "putAway" } });
    expect(onPutAway).toHaveBeenCalledOnce();
    expect(pressed.last?.accessibilityActions).toEqual([
      { name: "putAway", label: "Put away" },
    ]);
  });
});
