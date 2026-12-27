// @vitest-environment jsdom
import React from "react";
import { act, renderHook, screen } from "@testing-library/react";
import type { ViewInstance } from "react-native";
import { renderComponent } from "../../../../test/utils/render-component";
import { SendLift, useSendLift } from "../SendLift";

const springs = vi.hoisted((): number[] => []);
// The shared mock never says that a spring has finished.
vi.mock("react-native-reanimated", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-native-reanimated")>()),
  withSpring: (to: number, _config: object, done?: (ok: boolean) => void) => {
    springs.push(to);
    done?.(true);
    return to;
  },
}));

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
    const { wordsRef, messageRef: place } = hook.result.current;
    const messageRef = (at: ViewInstance | null) => act(() => place(at));
    wordsRef.current = view(() => ({ x: 16, y: 688, width: 250 }));
    return { ...hook, messageRef, now: () => hook.result.current };
  }

  it("waits for the message to hold still, then goes there", () => {
    const { now, messageRef } = setup();
    let y = 560;
    messageRef(view(() => ({ x: 280, y: (y -= 10), width: 80 })));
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
    messageRef(view(() => ({ x: 280, y: 500, width: 80 })));
    frames(60);
    expect(now().lift?.to).toEqual({ x: 280, y: 500, width: 80, height: 24 });
    act(() => now().end(now().lift?.id));
    expect(now().lift).toBeNull();
    expect(now().isFlying()).toBe(false);
  });

  it("follows the message when the chat scrolls on under the words", () => {
    const { now, messageRef } = setup();
    let y = 500;
    messageRef(view(() => ({ x: 280, y, width: 80 })));
    act(() => now().begin("a soup"));
    frames(60);
    expect(now().lift?.to?.y).toBe(500);
    y = 406;
    frames(60);
    expect(now().lift?.to?.y).toBe(406);
    // Still on its way past the time it had to find a place.
    frames(400);
    expect(now().lift?.to?.y).toBe(406);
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
    messageRef(view(() => ({ x: 80, y: 60, width: 296 })));
    act(() => now().begin("a very long soup"));
    frames(60);
    expect(now().lift).toBeNull();
    expect(now().isFlying()).toBe(false);
  });

  it("ends when the message goes, as when it wasn't sent", () => {
    const { now, messageRef } = setup();
    act(() => now().begin("a soup"));
    messageRef(view(() => ({ x: 280, y: 500, width: 80 })));
    frames(60);
    expect(now().lift?.to).not.toBeNull();
    messageRef(null);
    expect(now().lift).toBeNull();
    expect(now().isFlying()).toBe(false);
  });

  it("goes by the screen's own corner, as in a tablet's column", () => {
    const { now, messageRef } = setup();
    now().screenRef.current = view(() => ({ x: 137, y: 20, width: 560 }));
    act(() => now().begin("a soup"));
    messageRef(view(() => ({ x: 500, y: 500, width: 80 })));
    frames(60);
    expect(now().lift).toMatchObject({
      from: { x: 16 - 137, y: 680 },
      to: { x: 363, y: 480 },
    });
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
  it("says it has landed, once there is a place to go", () => {
    const at = { x: 280, y: 500, width: 80, height: 24 };
    const lift = { id: 7, text: "a soup", from: { ...at, x: 16 } };
    const onLanded = vi.fn();
    const { rerender } = renderComponent(
      <SendLift lift={{ ...lift, to: null }} onLanded={onLanded} />,
    );
    expect(onLanded).not.toHaveBeenCalled();
    rerender(<SendLift lift={{ ...lift, to: at }} onLanded={onLanded} />);
    expect(onLanded).toHaveBeenCalledExactlyOnceWith(7);
  });

  it("goes on to where the message has moved", () => {
    const at = { x: 280, y: 500, width: 80, height: 24 };
    const lift = { id: 7, text: "a soup", from: { ...at, x: 16, y: 700 } };
    const draw = (to: typeof at) => (
      <SendLift lift={{ ...lift, to }} onLanded={vi.fn()} />
    );
    const { rerender } = renderComponent(draw(at));
    springs.length = 0;
    rerender(draw({ ...at, y: 406 }));
    expect(springs).toContain(-294);
  });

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
