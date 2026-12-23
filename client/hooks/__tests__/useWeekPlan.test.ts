// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { useWeekPlan } from "../useWeekPlan";
import {
  invalidateMealPlanItems,
  useConfirmMealPlanItem,
} from "../useMealPlan";
import { createQueryWrapper } from "../../../test/utils/query-wrapper";

const { mockApiRequest } = vi.hoisted(() => ({ mockApiRequest: vi.fn() }));
vi.mock("@/lib/query-client", () => ({
  apiRequest: (...args: unknown[]) => mockApiRequest(...args),
}));

const URL = "/api/meal-plan/week?start=2026-12-22";
const week = { startDate: "2026-12-22", meals: [] };
const reads = () =>
  mockApiRequest.mock.calls.filter(([, url]) => url === URL).length;

async function setup() {
  const { wrapper, queryClient } = createQueryWrapper();
  const { result } = renderHook(
    () => ({ week: useWeekPlan("2026-12-22"), log: useConfirmMealPlanItem() }),
    { wrapper },
  );
  await waitFor(() => expect(result.current.week.isSuccess).toBe(true));
  return { result, queryClient };
}

describe("useWeekPlan", () => {
  beforeEach(() => {
    mockApiRequest.mockReset();
    mockApiRequest.mockResolvedValue({ json: async () => week });
  });

  it("reads seven days from the day given", async () => {
    const { result } = await setup();
    expect(result.current.week.data).toEqual(week);
    expect(mockApiRequest).toHaveBeenCalledWith("GET", URL);
  });

  // The refreshes match on the key's first part, so a key of its own would
  // leave the week showing the plan as it was.
  it("is refreshed when the meal plan changes", async () => {
    const { queryClient } = await setup();
    invalidateMealPlanItems(queryClient);
    await waitFor(() => expect(reads()).toBe(2));
  });

  it("is refreshed when a planned meal is logged", async () => {
    const { result } = await setup();
    act(() => result.current.log.mutate(9));
    await waitFor(() => expect(reads()).toBe(2));
  });
});
