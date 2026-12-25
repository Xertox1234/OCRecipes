// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { onlineManager } from "@tanstack/react-query";

import { QUERY_KEYS } from "@/lib/query-keys";
import { createQueryWrapper } from "../../../test/utils/query-wrapper";
import { useAiSends } from "../useAiSends";

const { apiRequest } = vi.hoisted(() => ({ apiRequest: vi.fn() }));
vi.mock("@/lib/query-client", () => ({ apiRequest }));

const page = (ids: number[], nextCursor: number | null = null) => ({
  sends: ids.map((id) => ({
    id,
    occasion: "coach",
    sent: ["message", "from_a_newer_server"],
    lookedUp: [],
    companies: ["OpenRouter"],
    messageId: null,
    createdAt: "2026-12-25T19:00:00.000Z",
  })),
  nextCursor,
});
const answer = (body: unknown) =>
  apiRequest.mockResolvedValueOnce({ json: async () => body });
const setup = (retry: number | false = false) => {
  const { wrapper, queryClient } = createQueryWrapper();
  queryClient.setDefaultOptions({ queries: { retry, retryDelay: 1 } });
  return { ...renderHook(() => useAiSends(), { wrapper }), queryClient };
};

beforeEach(() => {
  apiRequest.mockReset();
  onlineManager.setOnline(true);
});
afterEach(() => onlineManager.setOnline(true));

describe("useAiSends", () => {
  it("reads the newest page, then the older ones, each entry once", async () => {
    answer(page([5, 4], 4));
    const { result } = setup();
    expect(result.current.status).toBe("loading");
    await waitFor(() => expect(result.current.status).toBe("ready"));
    expect(result.current.sends.map((s) => s.id)).toEqual([5, 4]);
    expect(result.current.sends[0].sent).toEqual(["message", "other"]);

    answer(page([4, 3]));
    act(() => result.current.loadMore());
    await waitFor(() => expect(result.current.sends).toHaveLength(3));
    act(() => result.current.loadMore());
    expect(apiRequest.mock.calls.map((c) => c[1])).toEqual([
      "/api/user/ai-sends",
      "/api/user/ai-sends?before=4",
    ]);
  });

  it("says a first read failed, and reads again when asked", async () => {
    apiRequest.mockRejectedValueOnce(new Error("no"));
    const { result } = setup();
    await waitFor(() => expect(result.current.status).toBe("failed"));
    answer(page([1]));
    act(() => result.current.retry());
    await waitFor(() => expect(result.current.status).toBe("ready"));
  });

  it("offline, says it failed instead of waiting", async () => {
    onlineManager.setOnline(false);
    const { result } = setup();
    await waitFor(() => expect(result.current.status).toBe("failed"));
    expect(apiRequest).not.toHaveBeenCalled();
  });

  it("keeps the entries when an older page fails, and can ask again", async () => {
    answer(page([5], 5));
    const { result } = setup();
    await waitFor(() => expect(result.current.status).toBe("ready"));
    apiRequest.mockRejectedValueOnce(new Error("no"));
    act(() => result.current.loadMore());
    await waitFor(() => expect(result.current.more).toBe("failed"));
    expect(result.current.sends).toHaveLength(1);
    answer(page([4]));
    act(() => result.current.loadMore());
    await waitFor(() => expect(result.current.sends).toHaveLength(2));
    expect(result.current.more).toBe("idle");
  });

  it("says when the list it shows could not be refreshed", async () => {
    answer(page([1]));
    const { result } = setup();
    await waitFor(() => expect(result.current.status).toBe("ready"));
    expect(result.current.isOutdated).toBe(false);
    apiRequest.mockRejectedValueOnce(new Error("no"));
    act(() => result.current.retry());
    await waitFor(() => expect(result.current.isOutdated).toBe(true));
    expect(result.current.sends).toHaveLength(1);
    answer(page([2, 1]));
    act(() => result.current.retry());
    await waitFor(() => expect(result.current.sends).toHaveLength(2));
    expect(result.current.isOutdated).toBe(false);
  });

  it("doesn't call an old empty list empty until a new read says so", async () => {
    answer(page([]));
    const { result } = setup();
    await waitFor(() => expect(result.current.status).toBe("ready"));
    let fail = (_: Error) => {};
    apiRequest.mockReturnValueOnce(new Promise((_, no) => (fail = no)));
    act(() => result.current.retry());
    await waitFor(() => expect(result.current.status).toBe("loading"));
    act(() => fail(new Error("no")));
    await waitFor(() => expect(result.current.status).toBe("failed"));
  });

  it("offline at the end of a page, says so, and goes on when asked", async () => {
    answer(page([5], 5));
    const { result } = setup();
    await waitFor(() => expect(result.current.status).toBe("ready"));
    act(() => onlineManager.setOnline(false));
    act(() => result.current.loadMore());
    expect(result.current.more).toBe("failed");
    act(() => onlineManager.setOnline(true));
    answer(page([4]));
    act(() => result.current.loadMore());
    await waitFor(() => expect(result.current.sends).toHaveLength(2));
    expect(result.current.more).toBe("idle");
  });

  it("losing the connection while older entries load blames only those", async () => {
    answer(page([5], 5));
    const { result } = setup(1);
    await waitFor(() => expect(result.current.status).toBe("ready"));
    let fail = (_: Error) => {};
    apiRequest.mockReturnValueOnce(new Promise((_, no) => (fail = no)));
    act(() => result.current.loadMore());
    await waitFor(() => expect(result.current.more).toBe("loading"));
    act(() => onlineManager.setOnline(false));
    // A retry waits for the connection instead of failing.
    act(() => fail(new Error("offline")));
    await waitFor(() => expect(result.current.more).toBe("failed"));
    expect(result.current.isOutdated).toBe(false);
  });

  it("a refresh by itself that fails isn't blamed on the older entries", async () => {
    answer(page([5], 5));
    const { result } = setup();
    await waitFor(() => expect(result.current.status).toBe("ready"));
    answer(page([4]));
    act(() => result.current.loadMore());
    await waitFor(() => expect(result.current.sends).toHaveLength(2));

    let fail = (_: Error) => {};
    apiRequest.mockReturnValueOnce(new Promise((_, no) => (fail = no)));
    act(() => onlineManager.setOnline(false));
    act(() => onlineManager.setOnline(true));
    await waitFor(() => expect(apiRequest).toHaveBeenCalledTimes(3));
    expect(result.current.more).toBe("idle");
    act(() => fail(new Error("no")));
    await waitFor(() => expect(result.current.isOutdated).toBe(true));
    expect(result.current.more).toBe("idle");
  });

  it("nor one that waits for a connection, after older entries came", async () => {
    answer(page([5], 5));
    const { result } = setup(1);
    await waitFor(() => expect(result.current.status).toBe("ready"));
    answer(page([4]));
    act(() => result.current.loadMore());
    await waitFor(() => expect(result.current.sends).toHaveLength(2));

    let fail = (_: Error) => {};
    apiRequest.mockReturnValueOnce(new Promise((_, no) => (fail = no)));
    act(() => onlineManager.setOnline(false));
    act(() => onlineManager.setOnline(true));
    await waitFor(() => expect(apiRequest).toHaveBeenCalledTimes(3));
    act(() => onlineManager.setOnline(false));
    act(() => fail(new Error("offline")));
    await waitFor(() => expect(result.current.isOutdated).toBe(true));
    expect(result.current.more).toBe("idle");
  });

  it("nor one that fails after the older entries failed", async () => {
    answer(page([5], 5));
    const { result } = setup();
    await waitFor(() => expect(result.current.status).toBe("ready"));
    apiRequest.mockRejectedValueOnce(new Error("no"));
    act(() => result.current.loadMore());
    await waitFor(() => expect(result.current.more).toBe("failed"));

    apiRequest.mockRejectedValueOnce(new Error("no"));
    act(() => onlineManager.setOnline(false));
    act(() => onlineManager.setOnline(true));
    await waitFor(() => expect(result.current.isOutdated).toBe(true));
    expect(result.current.more).toBe("idle");
  });

  it("is not kept on the phone", async () => {
    answer(page([1]));
    const { result, queryClient } = setup();
    await waitFor(() => expect(result.current.status).toBe("ready"));
    const [query] = queryClient.getQueryCache().getAll();
    const kept = Object.values(QUERY_KEYS).map((k) => k[0]);
    expect(kept).not.toContain(query.queryKey[0]);
  });
});
