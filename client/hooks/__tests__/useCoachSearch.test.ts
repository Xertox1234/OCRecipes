// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { onlineManager } from "@tanstack/react-query";

import { createQueryWrapper } from "../../../test/utils/query-wrapper";
import { useCoachSearch } from "../useCoachSearch";

const { apiRequest } = vi.hoisted(() => ({ apiRequest: vi.fn() }));
vi.mock("@/lib/query-client", () => ({ apiRequest }));

const page = (ids: number[], hasMore = false) => ({
  results: ids.map((messageId) => ({
    messageId,
    createdAt: "2026-12-16T19:00:00.000Z",
    role: "user",
    text: "salmon",
    lines: [],
  })),
  hasMore,
});
const answer = (body: unknown) =>
  apiRequest.mockResolvedValueOnce({ json: async () => body });
const urls = () => apiRequest.mock.calls.map((c) => c[1]);
/** The answer is drawn a tick after it is asked for. */
const settle = async (ms = 0) => {
  await act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
  await act(async () => void (await vi.advanceTimersByTimeAsync(1)));
};

function setup() {
  const { wrapper } = createQueryWrapper();
  const { result } = renderHook(() => useCoachSearch(), { wrapper });
  const type = async (text: string) => {
    act(() => result.current.setTyped(text));
    await settle(400);
  };
  return { result, type };
}
const ids = (r: { current: ReturnType<typeof useCoachSearch> }) =>
  r.current.results.map((x) => x.messageId);

beforeEach(() => {
  vi.useFakeTimers();
  apiRequest.mockReset();
  onlineManager.setOnline(true);
});
afterEach(() => {
  vi.useRealTimers();
});

describe("useCoachSearch", () => {
  it("asks once the typing stops, and not for too little", async () => {
    const { result, type } = setup();
    expect(result.current.status).toBe("idle");
    await type("s");
    expect(result.current.status).toBe("idle");
    expect(apiRequest).not.toHaveBeenCalled();

    answer(page([5, 3]));
    act(() => result.current.setTyped("sal"));
    await settle(100);
    act(() => result.current.setTyped("salmon & rice"));
    // Waiting for the typing to stop is searching too, never "nothing found".
    expect(result.current.status).toBe("loading");
    await settle(400);
    expect(urls()).toEqual(["/api/chat/search?q=salmon+rice"]);
    expect(result.current.status).toBe("ready");
    expect(ids(result)).toEqual([5, 3]);
  });

  it("looks in one kind, and in everything again", async () => {
    const { result, type } = setup();
    answer(page([5, 3]));
    await type("salmon");
    answer(page([3]));
    act(() => result.current.setKind("meals"));
    await settle();
    expect(urls()[1]).toBe("/api/chat/search?q=salmon&kinds=meals");
    expect(ids(result)).toEqual([3]);
    act(() => result.current.setKind(null));
    await settle();
    expect(ids(result)).toEqual([5, 3]);
  });

  it("says a search that failed did, and tries again", async () => {
    const { result, type } = setup();
    apiRequest.mockRejectedValueOnce(new Error("down"));
    await type("salmon");
    expect(result.current.status).toBe("failed");
    answer(page([5]));
    act(() => result.current.retry());
    await settle();
    expect(result.current.status).toBe("ready");
  });

  it("fails at once without a connection", async () => {
    onlineManager.setOnline(false);
    const { result, type } = setup();
    await type("salmon");
    expect(result.current.status).toBe("failed");
  });

  it("steps through the results, reading on where the page ends", async () => {
    const { result, type } = setup();
    answer(page([9, 8], true));
    await type("salmon");
    act(() => result.current.setAt(9));
    expect(result.current.place).toEqual({
      index: 0,
      newer: false,
      older: true,
    });
    await act(async () => {
      expect(await result.current.neighbour("older")).toBe(8);
      expect(await result.current.neighbour("newer")).toBeNull();
    });

    act(() => result.current.setAt(8));
    expect(result.current.place).toMatchObject({ newer: true, older: true });
    answer(page([4]));
    let next: number | null | "failed" = null;
    await act(async () => {
      next = await result.current.neighbour("older");
    });
    expect(next).toBe(4);
    expect(urls()[1]).toBe("/api/chat/search?q=salmon&before=8");
    await settle();
    act(() => result.current.setAt(4));
    expect(result.current.place).toEqual({
      index: 2,
      newer: true,
      older: false,
    });
  });

  it("tells a step that could not be read from the last result", async () => {
    const { result, type } = setup();
    answer(page([9], true));
    await type("salmon");
    act(() => result.current.setAt(9));
    apiRequest.mockRejectedValueOnce(new Error("down"));
    await act(async () => {
      expect(await result.current.neighbour("older")).toBe("failed");
    });
    await settle();
    expect(result.current.more).toBe("failed");
    expect(result.current.status).toBe("ready");
  });

  it("starts over when it ends", async () => {
    const { result, type } = setup();
    answer(page([9]));
    await type("salmon");
    act(() => {
      result.current.setKind("meals");
      result.current.setAt(9);
    });
    act(() => result.current.end());
    expect(result.current).toMatchObject({
      typed: "",
      kind: null,
      at: null,
      place: null,
      status: "idle",
    });
  });
});
