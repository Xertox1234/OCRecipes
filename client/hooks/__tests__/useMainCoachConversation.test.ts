// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { createQueryWrapper } from "../../../test/utils/query-wrapper";
import { useMainCoachConversation } from "../useCoachTimeline";

const { apiRequest, day } = vi.hoisted(() => ({
  apiRequest: vi.fn(),
  day: { today: "2026-12-24", isCoachShown: true },
}));
vi.mock("@/lib/query-client", () => ({ apiRequest }));
vi.mock("@/lib/timezone", () => ({
  getDeviceTimezone: () => "America/Phoenix",
}));
vi.mock("@react-navigation/native", () => ({
  useIsFocused: () => day.isCoachShown,
}));
vi.mock("@/hooks/useLocalToday", () => ({ useLocalToday: () => day.today }));

const open = () => {
  const { wrapper } = createQueryWrapper();
  return renderHook(() => useMainCoachConversation(), { wrapper });
};
const settle = () =>
  act(() => new Promise<void>((resolve) => setTimeout(resolve, 20)));

beforeEach(() => {
  vi.clearAllMocks();
  day.today = "2026-12-24";
  day.isCoachShown = true;
  apiRequest.mockResolvedValue({ json: async () => ({ id: 7 }) });
});

// The server starts the notes about past days on this call.
describe("useMainCoachConversation", () => {
  it("says where the phone is", async () => {
    const { result } = open();
    await waitFor(() => expect(result.current.data).toEqual({ id: 7 }));
    expect(apiRequest).toHaveBeenCalledWith(
      "POST",
      "/api/chat/main",
      undefined,
      { headers: { "X-Timezone": "America/Phoenix" } },
    );
  });

  it("opens the chat once a day, however often the screen draws", async () => {
    const { result, rerender } = open();
    await waitFor(() => expect(result.current.data).toBeTruthy());
    rerender();
    await settle();
    expect(apiRequest).toHaveBeenCalledTimes(1);
  });

  it("opens it again on a new day, and keeps the chat meanwhile", async () => {
    const { result, rerender } = open();
    await waitFor(() => expect(result.current.data).toBeTruthy());
    apiRequest.mockReturnValue(new Promise(() => {}));
    day.today = "2026-12-25";
    rerender();
    await waitFor(() => expect(apiRequest).toHaveBeenCalledTimes(2));
    expect(result.current.data).toEqual({ id: 7 });
    rerender();
    await settle();
    expect(apiRequest).toHaveBeenCalledTimes(2);
  });

  // The Coach stays mounted behind the other tabs, and the privacy page says
  // the notes are written "when you open the Coach".
  it("waits for the Coach to be opened on the new day", async () => {
    const { result, rerender } = open();
    await waitFor(() => expect(result.current.data).toBeTruthy());
    day.isCoachShown = false;
    rerender();
    day.today = "2026-12-25";
    rerender();
    await settle();
    expect(apiRequest).toHaveBeenCalledTimes(1);

    day.isCoachShown = true;
    rerender();
    await waitFor(() => expect(apiRequest).toHaveBeenCalledTimes(2));
    day.isCoachShown = false;
    rerender();
    day.isCoachShown = true;
    rerender();
    await settle();
    expect(apiRequest).toHaveBeenCalledTimes(2);
  });

  it("keeps the chat when that fails", async () => {
    const { result, rerender } = open();
    await waitFor(() => expect(result.current.data).toBeTruthy());
    apiRequest.mockRejectedValue(new Error("offline"));
    day.today = "2026-12-25";
    rerender();
    await waitFor(() => expect(apiRequest).toHaveBeenCalledTimes(2));
    await settle();
    expect(result.current.data).toEqual({ id: 7 });
  });
});
