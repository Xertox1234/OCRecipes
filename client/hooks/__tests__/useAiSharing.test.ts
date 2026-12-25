// @vitest-environment jsdom
import { QueryClient } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import { AI_SHARING_VERSION } from "@shared/lib/ai-sharing";
import { createQueryWrapper } from "../../../test/utils/query-wrapper";

import {
  AI_SHARING_READ_TIMEOUT_MS,
  aiSharingQueryOptions,
  useAiSharing,
} from "../useAiSharing";

const { mockApiRequest } = vi.hoisted(() => ({ mockApiRequest: vi.fn() }));
vi.mock("@/lib/query-client", () => ({
  apiRequest: (...args: unknown[]) => mockApiRequest(...args),
}));

// The root navigator holds its opening spinner on this read (privacy audit
// H3), so it must give up quickly instead of retrying a server that is down.
describe("aiSharingQueryOptions", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    mockApiRequest.mockReset();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("does not retry", () => {
    expect(aiSharingQueryOptions.retry).toBe(false);
  });

  it("gives up after a short deadline when the server hangs", async () => {
    mockApiRequest.mockImplementation(
      (_m: string, _r: string, _d: unknown, init: RequestInit) =>
        new Promise((_resolve, reject) => {
          init.signal?.addEventListener("abort", () =>
            reject(new Error("aborted")),
          );
        }),
    );
    const client = new QueryClient();

    const read = client.fetchQuery(aiSharingQueryOptions);
    const settled = expect(read).rejects.toThrow("aborted");
    await vi.advanceTimersByTimeAsync(AI_SHARING_READ_TIMEOUT_MS);
    await settled;
  });

  it("returns the status when the server answers", async () => {
    mockApiRequest.mockResolvedValue({
      json: async () => ({ allowed: true, answered: true }),
    });

    await expect(
      new QueryClient().fetchQuery(aiSharingQueryOptions),
    ).resolves.toEqual({ allowed: true, answered: true });
  });
});

// Without it the server records an older list, and the question would open at
// every start.
it("an answer says which list this app showed", async () => {
  mockApiRequest.mockReset();
  mockApiRequest.mockResolvedValue({
    json: async () => ({ allowed: true, answered: true, version: null }),
  });
  const { wrapper } = createQueryWrapper();
  const { result } = renderHook(() => useAiSharing(), { wrapper });
  await act(async () => {
    await result.current.answer(true);
  });
  expect(mockApiRequest).toHaveBeenCalledWith("PUT", "/api/user/ai-sharing", {
    allowed: true,
    version: AI_SHARING_VERSION,
  });
});
