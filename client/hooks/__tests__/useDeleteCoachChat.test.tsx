// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { createQueryWrapper } from "../../../test/utils/query-wrapper";
import { recordCardTap, takeCardTaps } from "@/lib/coach-card-tap-store";
import {
  getUnreadCoachReplyIds,
  markCoachReplyUnread,
} from "../useCoachUnreadReplies";
import { useDeleteCoachChat } from "../useDeleteCoachChat";

const { mockApiRequest, mockClearChatSearches, mockToast } = vi.hoisted(() => ({
  mockToast: { success: vi.fn(), error: vi.fn() },
  mockApiRequest: vi.fn(),
  mockClearChatSearches: vi.fn(async () => true),
}));
vi.mock("@/lib/query-client", () => ({
  apiRequest: (...args: unknown[]) => mockApiRequest(...args),
}));
vi.mock("@/context/ToastContext", () => ({ useToast: () => mockToast }));
vi.mock("@/lib/recent-chat-searches", () => ({
  clearChatSearches: () => mockClearChatSearches(),
}));

/** What the phone holds of the chat. */
const KEPT_HERE = [
  ["/api/chat/main"],
  ["/api/chat/timeline"],
  ["/api/chat/timeline", "past", 1],
  ["/api/chat/days", "2026-12", "America/Denver"],
  ["/api/chat/search", "fish"],
];

function setup() {
  const { wrapper, queryClient } = createQueryWrapper();
  for (const key of KEPT_HERE) queryClient.setQueryData(key, { old: true });
  queryClient.setQueryData(["/api/user/ai-sends"], { old: true });
  queryClient.setQueryData(["/api/daily-summary"], { mine: true });
  markCoachReplyUnread(queryClient, 5);
  recordCardTap({ messageId: 3, blockIndex: 0, control: "button" });
  const { result, unmount } = renderHook(() => useDeleteCoachChat(), {
    wrapper,
  });
  return { queryClient, result, unmount };
}

describe("useDeleteCoachChat", () => {
  beforeEach(() => vi.clearAllMocks());

  it("deletes it on the server, then leaves nothing of it on the phone", async () => {
    mockApiRequest.mockResolvedValue({});
    const { queryClient, result } = setup();
    await act(() => result.current.mutateAsync());

    expect(mockApiRequest).toHaveBeenCalledExactlyOnceWith(
      "DELETE",
      "/api/chat/coach",
    );
    for (const key of KEPT_HERE)
      expect(queryClient.getQueryData(key), String(key)).toBeUndefined();
    expect(getUnreadCoachReplyIds(queryClient)).toEqual([]);
    expect(takeCardTaps(() => true)).toEqual([]);
    expect(mockClearChatSearches).toHaveBeenCalledTimes(1);
    // Its links to messages are stale.
    expect(
      queryClient.getQueryState(["/api/user/ai-sends"])?.isInvalidated,
    ).toBe(true);
    expect(queryClient.getQueryData(["/api/daily-summary"])).toEqual({
      mine: true,
    });
  });

  it("keeps everything when the server refused", async () => {
    mockApiRequest.mockRejectedValue(new Error("offline"));
    const { queryClient, result } = setup();
    await act(() => result.current.mutateAsync().catch(() => undefined));
    for (const key of KEPT_HERE)
      expect(queryClient.getQueryData(key)).toEqual({ old: true });
    expect(getUnreadCoachReplyIds(queryClient)).toEqual([5]);
    expect(mockClearChatSearches).not.toHaveBeenCalled();
  });

  // Back out of Settings before the server answers: a delete that failed must
  // not pass for one that worked.
  it.each([
    ["failed", mockToast.error, "Couldn't delete the chat. Please try again."],
    ["worked", mockToast.success, "Coach chat deleted"],
  ])("says it %s after Settings is closed", async (how, shown, words) => {
    let answer = () => {};
    mockApiRequest.mockImplementation(
      () =>
        new Promise((resolve, reject) => {
          answer = () =>
            how === "failed" ? reject(new Error("offline")) : resolve({});
        }),
    );
    const { result, unmount } = setup();
    act(() => result.current.mutate());
    await vi.waitFor(() => expect(mockApiRequest).toHaveBeenCalled());
    unmount();
    answer();
    await vi.waitFor(() =>
      expect(shown).toHaveBeenCalledExactlyOnceWith(words),
    );
    expect(
      mockToast.error.mock.calls.length + mockToast.success.mock.calls.length,
    ).toBe(1);
  });
});
