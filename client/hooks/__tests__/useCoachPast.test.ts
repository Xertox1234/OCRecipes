// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { onlineManager } from "@tanstack/react-query";

import { createQueryWrapper } from "../../../test/utils/query-wrapper";
import { type PastAnchor, useCoachPast } from "../useCoachPast";
import { COACH_TIMELINE_KEY, refreshCoachTimeline } from "../useCoachTimeline";

const { apiRequest } = vi.hoisted(() => ({ apiRequest: vi.fn() }));
vi.mock("@/lib/query-client", () => ({ apiRequest }));
vi.mock("@/lib/timezone", () => ({
  getDeviceTimezone: () => "America/Edmonton",
}));

const page = (ids: number[], hasMore: boolean, hasNewer: boolean) => ({
  messages: ids.map((id) => ({
    id,
    conversationId: 7,
    role: "user" as const,
    content: `m${id}`,
    createdAt: "2026-12-16T19:00:00.000Z",
  })),
  hasMore,
  hasNewer,
});
const answer = (body: unknown) =>
  apiRequest.mockResolvedValueOnce({ json: async () => body });
const urls = () => apiRequest.mock.calls.map((c) => c[1]);

function setup(kept = createQueryWrapper()) {
  const { wrapper, queryClient } = kept;
  const { result, unmount } = renderHook(() => useCoachPast(), { wrapper });
  const open = async (anchor: PastAnchor) => {
    let outcome: string | undefined;
    await act(async () => {
      outcome = await result.current.open(anchor);
    });
    return outcome;
  };
  const ids = () =>
    result.current.past?.pages.map((p) => p.map((m) => m.id)) ?? null;
  return { result, queryClient, open, ids, unmount };
}

beforeEach(() => {
  apiRequest.mockReset();
  onlineManager.setOnline(true);
});

describe("useCoachPast", () => {
  it("opens a day as the phone counts days, and pages both ways", async () => {
    const { result, open, ids } = setup();
    expect(result.current.past).toBeNull();
    answer(page([6, 5], true, true));
    expect(await open({ from: "2026-12-16" })).toBe("opened");
    expect(apiRequest).toHaveBeenCalledWith(
      "GET",
      "/api/chat/timeline?limit=50&from=2026-12-16",
      undefined,
      expect.objectContaining({
        headers: { "X-Timezone": "America/Edmonton" },
      }),
    );
    expect(ids()).toEqual([[6, 5]]);

    answer(page([8, 7], true, false));
    act(() => result.current.past?.loadNewer());
    // Newest page first, as everywhere.
    await waitFor(() =>
      expect(ids()).toEqual([
        [8, 7],
        [6, 5],
      ]),
    );
    answer(page([4], false, true));
    act(() => result.current.past?.loadOlder());
    await waitFor(() => expect(ids()).toEqual([[8, 7], [6, 5], [4]]));
    expect(urls().slice(1)).toEqual([
      "/api/chat/timeline?limit=50&after=6",
      "/api/chat/timeline?limit=50&before=5",
    ]);
    expect(result.current.past).toMatchObject({
      hasOlder: false,
      hasNewer: false,
    });
    // Both ends reached: nothing more is asked.
    act(() => {
      result.current.past?.loadOlder();
      result.current.past?.loadNewer();
    });
    expect(apiRequest).toHaveBeenCalledTimes(3);
  });

  it("opens around a message, and again as a new visit", async () => {
    const { result, open } = setup();
    answer(page([6, 5], true, true));
    await open({ around: 5 });
    expect(urls()).toEqual(["/api/chat/timeline?limit=50&around=5"]);
    const first = result.current.past?.key;
    act(() => result.current.close());
    expect(result.current.past).toBeNull();
    answer(page([6, 5], true, true));
    await open({ around: 5 });
    expect(result.current.past?.key).not.toBe(first);
  });

  it("stays at today when there is nothing from that day on", async () => {
    const { result, open } = setup();
    answer(page([], true, false));
    expect(await open({ from: "2027-01-01" })).toBe("nothing");
    expect(result.current.past).toBeNull();
  });

  it("stays where it is when the message is gone, though others are near", async () => {
    const { result, open } = setup();
    answer(page([7, 4], true, true));
    expect(await open({ around: 5 })).toBe("nothing");
    expect(result.current.past).toBeNull();
  });

  it("says so when it can't be read, offline at once", async () => {
    const { result, open } = setup();
    apiRequest.mockRejectedValueOnce(new Error("500: no"));
    expect(await open({ around: 5 })).toBe("failed");
    onlineManager.setOnline(false);
    expect(await open({ around: 5 })).toBe("failed");
    expect(apiRequest).toHaveBeenCalledTimes(1);
    expect(result.current.past).toBeNull();
  });

  it("tries a failed page again the next time it is reached", async () => {
    const { result, open, ids } = setup();
    answer(page([6, 5], true, true));
    await open({ around: 5 });
    apiRequest.mockRejectedValueOnce(new Error("500: no"));
    act(() => result.current.past?.loadNewer());
    await waitFor(() => expect(apiRequest).toHaveBeenCalledTimes(2));
    answer(page([7], true, false));
    await waitFor(() => {
      act(() => result.current.past?.loadNewer());
      expect(ids()).toEqual([[7], [6, 5]]);
    });
  });

  it("says which end is loading, and which failed", async () => {
    const { result, open } = setup();
    answer(page([6, 5], true, true));
    await open({ around: 5 });
    const ends = () => [result.current.past?.older, result.current.past?.newer];
    expect(ends()).toEqual(["idle", "idle"]);

    let fail: (e: Error) => void = () => {};
    apiRequest.mockReturnValueOnce(new Promise((_, no) => (fail = no)));
    act(() => result.current.past?.loadOlder());
    await waitFor(() => expect(ends()).toEqual(["loading", "idle"]));
    await act(async () => fail(new Error("500: no")));
    await waitFor(() => expect(ends()).toEqual(["failed", "idle"]));

    apiRequest.mockRejectedValueOnce(new Error("500: no"));
    act(() => result.current.past?.loadNewer());
    await waitFor(() => expect(ends()[1]).toBe("failed"));
    answer(page([7], true, false));
    act(() => result.current.past?.loadNewer());
    await waitFor(() => expect(ends()[1]).toBe("idle"));
  });

  it("counts a page waiting for a connection as failed", async () => {
    const { result, open } = setup();
    answer(page([6, 5], true, true));
    await open({ around: 5 });
    onlineManager.setOnline(false);
    act(() => result.current.past?.loadOlder());
    await waitFor(() => expect(result.current.past?.older).toBe("failed"));
    expect(result.current.past?.newer).toBe("idle");
  });

  it("doesn't call an end failed while it, or the other one, loads", async () => {
    const { result, open } = setup();
    answer(page([6, 5], true, true));
    await open({ around: 5 });
    const ends = () => [result.current.past?.older, result.current.past?.newer];
    apiRequest.mockRejectedValueOnce(new Error("500: no"));
    act(() => result.current.past?.loadOlder());
    await waitFor(() => expect(ends()).toEqual(["failed", "idle"]));

    let fail: (e: Error) => void = () => {};
    const hang = () =>
      apiRequest.mockReturnValueOnce(new Promise((_, no) => (fail = no)));
    hang();
    act(() => result.current.past?.loadNewer());
    await waitFor(() => expect(ends()).toEqual(["idle", "loading"]));
    await act(async () => fail(new Error("500: no")));
    await waitFor(() => expect(ends()).toEqual(["idle", "failed"]));
    hang();
    act(() => result.current.past?.loadNewer());
    // Tried again: it shows, and a second failure is said again.
    await waitFor(() => expect(ends()[1]).toBe("loading"));
    await act(async () => fail(new Error("500: no")));
    await waitFor(() => expect(ends()[1]).toBe("failed"));
  });

  it("doesn't call an end failed when another read waits offline", async () => {
    const { result, queryClient, open, ids } = setup();
    answer(page([6, 5], true, true));
    await open({ around: 5 });
    answer(page([4], false, true));
    act(() => result.current.past?.loadOlder());
    await waitFor(() => expect(ids()).toEqual([[6, 5], [4]]));
    onlineManager.setOnline(false);
    act(
      () =>
        void queryClient.invalidateQueries({ queryKey: COACH_TIMELINE_KEY }),
    );
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));
    expect(result.current.past?.older).toBe("idle");
  });

  it("can take back a jump and stay in the past already open", async () => {
    const { result, open, ids } = setup();
    answer(page([6, 5], true, true));
    await open({ around: 5 });
    let load: (v: unknown) => void = () => {};
    apiRequest.mockReturnValueOnce(new Promise((done) => (load = done)));
    let outcome: Promise<string> | undefined;
    act(() => {
      outcome = result.current.open({ around: 50 });
    });
    act(() => result.current.cancel());
    await act(async () => {
      load({ json: async () => page([50], true, true) });
      expect(await outcome).toBe("left");
    });
    expect(ids()).toEqual([[6, 5]]);
  });

  it("goes on as before when there was no jump to take back", async () => {
    const { result, open, ids } = setup();
    answer(page([6, 5], true, true));
    await open({ around: 5 });
    act(() => result.current.cancel());
    answer(page([4], false, true));
    act(() => result.current.past?.loadOlder());
    await waitFor(() => expect(ids()).toEqual([[6, 5], [4]]));
    answer(page([7], true, false));
    act(() => result.current.past?.loadNewer());
    await waitFor(() => expect(ids()).toEqual([[7], [6, 5], [4]]));
    answer(page([50], true, true));
    expect(await open({ around: 50 })).toBe("opened");
    expect(ids()).toEqual([[50]]);
  });

  it("keeps the app's time limit, which a signal would switch off", async () => {
    const { open } = setup();
    answer(page([6, 5], true, true));
    await open({ around: 5 });
    expect(apiRequest.mock.calls[0][3]?.signal).toBeUndefined();
  });

  it("drops a jump that was left before it loaded", async () => {
    const { result } = setup();
    let load: (v: unknown) => void = () => {};
    apiRequest.mockReturnValueOnce(new Promise((done) => (load = done)));
    let outcome: Promise<string> | undefined;
    act(() => {
      outcome = result.current.open({ around: 5 });
    });
    act(() => result.current.close());
    await act(async () => {
      load({ json: async () => page([5], true, true) });
      expect(await outcome).toBe("left");
    });
    expect(result.current.past).toBeNull();
  });

  it("reads again after the screen was opened anew", async () => {
    const kept = createQueryWrapper();
    const first = setup(kept);
    answer(page([6, 5], true, true));
    await first.open({ around: 5 });
    first.unmount();
    const second = setup(kept);
    answer(page([40, 39], true, true));
    expect(await second.open({ around: 39 })).toBe("opened");
    expect(second.ids()).toEqual([[40, 39]]);
  });

  it("never touches the newest messages, nor they it", async () => {
    const { queryClient, open, ids } = setup();
    const newest = {
      pages: [page([90, 89], true, false), page([88], false, true)],
      pageParams: [undefined, 89],
    };
    queryClient.setQueryData(COACH_TIMELINE_KEY, newest);
    answer(page([6, 5], true, true));
    await open({ around: 5 });
    expect(queryClient.getQueryData(COACH_TIMELINE_KEY)).toEqual(newest);
    answer(page([91, 90, 89], true, false));
    await act(async () => void (await refreshCoachTimeline(queryClient)));
    expect(urls().at(-1)).toBe("/api/chat/timeline?limit=50");
    expect(ids()).toEqual([[6, 5]]);
  });

  it("reading the past does not make a new reply reload every page", async () => {
    const { result, queryClient, open } = setup();
    queryClient.setQueryData(COACH_TIMELINE_KEY, {
      pages: [page([90, 89], true, false), page([88], false, true)],
      pageParams: [undefined, 89],
    });
    answer(page([6, 5], true, true));
    await open({ around: 5 });
    // A page of the past that never comes.
    apiRequest.mockReturnValueOnce(new Promise(() => {}));
    act(() => result.current.past?.loadOlder());
    const invalidate = vi.spyOn(queryClient, "invalidateQueries");
    answer(page([91, 90, 89], true, false));
    await act(async () => void (await refreshCoachTimeline(queryClient)));
    expect(invalidate).not.toHaveBeenCalled();
  });
});
