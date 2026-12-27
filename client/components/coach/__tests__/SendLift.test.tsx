// @vitest-environment jsdom
import React from "react";
import { act, renderHook, screen } from "@testing-library/react";
import type { ViewInstance } from "react-native";
import { renderComponent } from "../../../../test/utils/render-component";
import { SendLift, useSendLift } from "../SendLift";

const view = (rect: () => { x: number; y: number; width: number }) =>
  ({
    getBoundingClientRect: () => ({ height: 24, ...rect() }),
  }) as unknown as ViewInstance;

describe("useSendLift", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());
  const frames = (ms: number) =>
    act(() => {
      vi.advanceTimersByTime(ms);
    });

  function setup(off = false) {
    const hook = renderHook(() => useSendLift(off));
    const { wordsRef, messageRef } = hook.result.current;
    wordsRef.current = view(() => ({ x: 16, y: 688, width: 250 }));
    return { ...hook, messageRef, now: () => hook.result.current };
  }

  it("waits for the message to hold still, then goes there", () => {
    const { now, messageRef } = setup();
    let y = 560;
    messageRef.current = view(() => ({ x: 280, y: (y -= 10), width: 80 }));
    act(() => now().begin(" a soup "));
    // From where the words are, inside the line's own space above them.
    expect(now().lift).toMatchObject({
      text: "a soup",
      from: { x: 16, y: 700 },
      to: null,
    });
    expect(now().isFlying()).toBe(true);
    frames(100);
    expect(now().lift?.to).toBeNull();
    messageRef.current = view(() => ({ x: 280, y: 500, width: 80 }));
    frames(60);
    expect(now().lift?.to).toEqual({ x: 280, y: 500, width: 80, height: 24 });
    act(() => now().end(now().lift?.id));
    expect(now().lift).toBeNull();
    expect(now().isFlying()).toBe(false);
  });

  it("gives up when the message has no place in time", () => {
    const { now } = setup();
    act(() => now().begin("a soup"));
    frames(250);
    expect(now().lift).not.toBeNull();
    frames(100);
    expect(now().lift).toBeNull();
    expect(now().isFlying()).toBe(false);
  });

  it("gives up on a message that starts above the chat", () => {
    const { now, messageRef } = setup();
    now().chatRef.current = view(() => ({ x: 0, y: 110, width: 402 }));
    messageRef.current = view(() => ({ x: 80, y: 60, width: 296 }));
    act(() => now().begin("a very long soup"));
    frames(60);
    expect(now().lift).toBeNull();
    expect(now().isFlying()).toBe(false);
  });

  it("a second send ends the first, whose landing then changes nothing", () => {
    const { now } = setup();
    act(() => now().begin("a soup"));
    const first = now().lift?.id;
    act(() => now().begin("a stew"));
    act(() => now().end(first));
    expect(now().lift?.text).toBe("a stew");
  });

  it("does nothing with Reduce Motion or a screen reader", () => {
    const { now } = setup(true);
    act(() => now().begin("a soup"));
    expect(now().lift).toBeNull();
    expect(now().isFlying()).toBe(false);
  });
});

describe("SendLift", () => {
  it("draws the words as wide as the message, out of a screen reader's way", () => {
    const at = { x: 280, y: 500, width: 80, height: 24 };
    renderComponent(
      <SendLift
        lift={{ id: 1, text: "a soup", from: { ...at, x: 16 }, to: at }}
        onLanded={vi.fn()}
      />,
    );
    const words = screen.getByText("a soup").parentElement!;
    // Laid out where they start, so nothing shows at the end first.
    expect(words.style).toMatchObject({
      left: "16px",
      top: "500px",
      width: "80px",
    });
    expect(screen.getByTestId("send-lift").getAttribute("aria-hidden")).toBe(
      "true",
    );
  });
});
