// @vitest-environment jsdom
import { renderHook, waitFor } from "@testing-library/react";
import { useDayLog } from "../useDayLog";
import { invalidateMealPlanItems } from "../useMealPlan";
import { QUERY_KEYS } from "@/lib/query-keys";
import { createQueryWrapper } from "../../../test/utils/query-wrapper";

const { mockApiRequest } = vi.hoisted(() => ({ mockApiRequest: vi.fn() }));
vi.mock("@/lib/query-client", () => ({
  apiRequest: (...args: unknown[]) => mockApiRequest(...args),
}));
vi.mock("@/lib/timezone", () => ({
  getDeviceTimezone: () => "Pacific/Auckland",
}));

const day = { date: "2026-12-22", items: [], planned: [] };

async function setup() {
  const { wrapper, queryClient } = createQueryWrapper();
  const { result } = renderHook(() => useDayLog("2026-12-22"), { wrapper });
  await waitFor(() => expect(result.current.isSuccess).toBe(true));
  return { result, queryClient };
}

describe("useDayLog", () => {
  beforeEach(() => {
    mockApiRequest.mockReset();
    mockApiRequest.mockResolvedValue({ json: async () => day });
  });

  it("reads the day's meals with the device timezone", async () => {
    const { result } = await setup();
    expect(result.current.data).toEqual(day);
    expect(mockApiRequest).toHaveBeenCalledWith(
      "GET",
      "/api/daily-log?date=2026-12-22",
      undefined,
      { headers: { "X-Timezone": "Pacific/Auckland" } },
    );
  });

  it("is refreshed by the invalidation every log makes", async () => {
    const { queryClient } = await setup();
    await queryClient.invalidateQueries({ queryKey: QUERY_KEYS.dailySummary });
    expect(mockApiRequest).toHaveBeenCalledTimes(2);
  });

  it("is refreshed when the meal plan changes", async () => {
    const { queryClient } = await setup();
    invalidateMealPlanItems(queryClient);
    await waitFor(() => expect(mockApiRequest).toHaveBeenCalledTimes(2));
  });
});
