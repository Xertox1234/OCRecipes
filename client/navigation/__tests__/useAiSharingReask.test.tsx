// @vitest-environment jsdom
import { renderHook, waitFor } from "@testing-library/react";
import { AI_SHARING_VERSION } from "@shared/lib/ai-sharing";

import { createQueryWrapper } from "../../../test/utils/query-wrapper";
import { useAiSharingReask } from "../useAiSharingReask";

const { mockApiRequest, mockOpen, nav } = vi.hoisted(() => ({
  mockApiRequest: vi.fn(),
  mockOpen: vi.fn(),
  nav: { isReady: () => true, getCurrentRoute: () => ({ name: "Main" }) },
}));
vi.mock("@/lib/query-client", () => ({ apiRequest: mockApiRequest }));
vi.mock("@/navigation/openAiSharing", () => ({ openAiSharing: mockOpen }));
vi.mock("@/navigation/navigationRef", () => ({ navigationRef: nav }));

const answerWith = (status: object) =>
  mockApiRequest.mockResolvedValue({ json: async () => status });

function open(enabled = true) {
  const { wrapper } = createQueryWrapper();
  return renderHook(({ on }) => useAiSharingReask(on), {
    wrapper,
    initialProps: { on: enabled },
  });
}

describe("asking again after the list of what is sent has changed", () => {
  beforeEach(() => {
    mockApiRequest.mockReset();
    mockOpen.mockReset();
  });

  it("asks once when the app opens, after a yes to an older list", async () => {
    answerWith({ allowed: true, answered: true, version: "2026-12-06.2" });
    const { rerender } = open();
    await waitFor(() => expect(mockOpen).toHaveBeenCalledTimes(1));
    rerender({ on: true });
    await Promise.resolve();
    expect(mockOpen).toHaveBeenCalledTimes(1);
  });

  it.each([
    [
      "a yes to this list",
      { allowed: true, answered: true, version: AI_SHARING_VERSION },
    ],
    ["a no", { allowed: false, answered: true, version: null }],
  ])("does not ask after %s", async (_name, status) => {
    answerWith(status);
    open();
    await waitFor(() => expect(mockApiRequest).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 20));
    expect(mockOpen).not.toHaveBeenCalled();
  });

  it("reads nothing before someone is signed in and past onboarding", async () => {
    open(false);
    await new Promise((r) => setTimeout(r, 20));
    expect(mockApiRequest).not.toHaveBeenCalled();
  });

  it("stays quiet when the status can't be read", async () => {
    mockApiRequest.mockRejectedValue(new Error("offline"));
    open();
    await waitFor(() => expect(mockApiRequest).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 20));
    expect(mockOpen).not.toHaveBeenCalled();
  });
});
