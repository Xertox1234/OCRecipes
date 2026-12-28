// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { keepReply, resetKeptReplies, useReplyKept } from "../kept-replies";

describe("keepReply", () => {
  beforeEach(() => resetKeptReplies());

  it("lets go of its own mark only: a meal logged from the reply stays", () => {
    const { result } = renderHook(() => useReplyKept(4));
    expect(result.current).toBe(false);
    let release = () => {};
    act(() => {
      keepReply(4);
      release = keepReply(4);
    });
    // Twice is once.
    act(() => release());
    act(() => release());
    expect(result.current).toBe(true);
  });

  it("is over when the only mark is let go, for that reply alone", () => {
    const { result } = renderHook(() => [useReplyKept(4), useReplyKept(5)]);
    let release = () => {};
    act(() => {
      release = keepReply(4);
      keepReply(5);
    });
    expect(result.current).toEqual([true, true]);
    act(() => release());
    expect(result.current).toEqual([false, true]);
  });
});
