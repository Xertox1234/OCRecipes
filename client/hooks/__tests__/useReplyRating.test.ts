// @vitest-environment jsdom
import { renderHook, act } from "@testing-library/react";
import * as RN from "react-native";

import { useReplyRating } from "../useReplyRating";
import { createQueryWrapper } from "../../../test/utils/query-wrapper";
import { chatMessagesKey } from "@/lib/query-keys";

const { mockApiRequest } = vi.hoisted(() => ({ mockApiRequest: vi.fn() }));
vi.mock("@/lib/query-client", () => ({
  apiRequest: (...args: unknown[]) => mockApiRequest(...args),
}));

const at = "2026-12-18T22:00:00.000Z";
const saved = (feedback: object) => ({
  json: () => Promise.resolve({ feedback: { ...feedback, at } }),
});

beforeEach(() => {
  vi.clearAllMocks();
});

function setup(metadata: unknown = null) {
  const { wrapper, queryClient } = createQueryWrapper();
  queryClient.setQueryData(chatMessagesKey(3), [{ id: 9, metadata }]);
  const hook = renderHook(
    () => useReplyRating({ conversationId: 3, messageId: 9, metadata }),
    { wrapper },
  );
  return { ...hook, queryClient };
}

it("starts from the rating saved on the reply", () => {
  const { result } = setup({ feedback: { rating: "down", at } });
  expect(result.current.rating).toBe("down");
});

it("a thumbs up is sent, shown at once, and written into the cache", async () => {
  mockApiRequest.mockResolvedValue(saved({ rating: "up" }));
  const announce = vi.spyOn(RN.AccessibilityInfo, "announceForAccessibility");
  const { result, queryClient } = setup();

  await act(async () => {
    await result.current.rate("up");
  });

  expect(mockApiRequest).toHaveBeenCalledWith(
    "PUT",
    "/api/chat/messages/9/feedback",
    { rating: "up" },
  );
  expect(result.current.rating).toBe("up");
  expect(result.current.reasonsOpen).toBe(false);
  expect(queryClient.getQueryData(chatMessagesKey(3))).toEqual([
    { id: 9, metadata: { feedback: { rating: "up", at } } },
  ]);
  expect(announce).toHaveBeenCalledWith("Rated helpful.");
});

it("a thumbs down opens the reasons; choosing one sends it", async () => {
  mockApiRequest.mockResolvedValueOnce(saved({ rating: "down" }));
  const { result } = setup();

  await act(async () => {
    await result.current.rate("down");
  });
  expect(result.current.rating).toBe("down");
  expect(result.current.reasonsOpen).toBe(true);

  mockApiRequest.mockResolvedValueOnce(
    saved({ rating: "down", reason: "ignored_my_profile" }),
  );
  await act(async () => {
    await result.current.chooseReason("ignored_my_profile");
  });
  expect(mockApiRequest).toHaveBeenLastCalledWith(
    "PUT",
    "/api/chat/messages/9/feedback",
    { rating: "down", reason: "ignored_my_profile" },
  );
  expect(result.current.reasonsOpen).toBe(false);
});

it("tapping the chosen thumb again takes the rating back", async () => {
  mockApiRequest.mockResolvedValue({});
  const { result, queryClient } = setup({
    blocks: [],
    feedback: { rating: "up", at },
  });

  await act(async () => {
    await result.current.rate("up");
  });

  expect(mockApiRequest).toHaveBeenCalledWith(
    "DELETE",
    "/api/chat/messages/9/feedback",
  );
  expect(result.current.rating).toBeNull();
  expect(queryClient.getQueryData(chatMessagesKey(3))).toEqual([
    { id: 9, metadata: { blocks: [] } },
  ]);
});

it("a failed send puts the old rating back and says so", async () => {
  mockApiRequest.mockRejectedValue(new Error("offline"));
  const { result } = setup();

  await act(async () => {
    await result.current.rate("up");
  });

  expect(result.current.rating).toBeNull();
  expect(result.current.error).toMatch(/couldn't save/i);
});

it("a second tap while the first is still saving changes nothing", async () => {
  let finish: (v: unknown) => void = () => {};
  mockApiRequest.mockReturnValueOnce(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  const { result } = setup();

  let first: Promise<void> = Promise.resolve();
  act(() => {
    first = result.current.rate("up");
  });
  await act(async () => {
    await result.current.rate("down");
  });
  expect(result.current.rating).toBe("up");
  expect(result.current.reasonsOpen).toBe(false);
  expect(mockApiRequest).toHaveBeenCalledTimes(1);

  await act(async () => {
    finish(saved({ rating: "up" }));
    await first;
  });
  expect(result.current.rating).toBe("up");
});

it("follows a rating that reaches the reply from elsewhere", () => {
  const { wrapper } = createQueryWrapper();
  const { result, rerender } = renderHook(
    ({ metadata }: { metadata: unknown }) =>
      useReplyRating({ conversationId: 3, messageId: 9, metadata }),
    { wrapper, initialProps: { metadata: null as unknown } },
  );
  expect(result.current.rating).toBeNull();
  rerender({ metadata: { feedback: { rating: "up", at } } });
  expect(result.current.rating).toBe("up");
  rerender({ metadata: null });
  expect(result.current.rating).toBeNull();
});

// L11: the server's answer is checked before it goes into the caches.
it("keeps the thumb and leaves the cache alone when the answer can't be read", async () => {
  mockApiRequest.mockResolvedValue({
    json: () => Promise.resolve({ feedback: { rating: "meh" } }),
  });
  const { result, queryClient } = setup();

  await act(async () => {
    await result.current.rate("up");
  });

  expect(result.current.rating).toBe("up");
  expect(result.current.error).toBeNull();
  expect(queryClient.getQueryData(chatMessagesKey(3))).toEqual([
    { id: 9, metadata: null },
  ]);
});
