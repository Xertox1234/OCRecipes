// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { onlineManager } from "@tanstack/react-query";

import { createQueryWrapper } from "../../../test/utils/query-wrapper";
import { useCoachMonth, useDayLines } from "../useCoachDays";

const { apiRequest } = vi.hoisted(() => ({ apiRequest: vi.fn() }));
vi.mock("@/lib/query-client", () => ({ apiRequest }));

const TZ = "America/Edmonton";
const TODAY = "2026-12-24";
const day = (date: string, meals: number) => ({
  date,
  chat: true,
  meals,
  recipes: 0,
  planned: 0,
  lists: 0,
});
/** What the server holds, by month. */
let held: Record<string, ReturnType<typeof day>[]>;
const urls = () => apiRequest.mock.calls.map((c) => c[1]);
const url = (month: string) => `/api/chat/days?month=${month}`;

beforeEach(() => {
  onlineManager.setOnline(true);
  held = {
    "2026-11": [day("2026-11-30", 1)],
    "2026-12": [day("2026-12-15", 2)],
  };
  apiRequest.mockReset();
  apiRequest.mockImplementation(async (_method: string, path: string) => ({
    json: async () => ({ days: held[path.slice(-7)] }),
  }));
});

describe("useCoachMonth", () => {
  it("reads a month as the phone counts days", async () => {
    const { wrapper } = createQueryWrapper();
    const { result } = renderHook(() => useCoachMonth("2026-12", TZ), {
      wrapper,
    });
    expect(result.current).toMatchObject({ status: "loading", days: null });
    await waitFor(() => expect(result.current.status).toBe("ready"));
    expect(result.current.days?.get("2026-12-15")).toEqual(
      day("2026-12-15", 2),
    );
    expect(apiRequest).toHaveBeenCalledWith("GET", url("2026-12"), undefined, {
      headers: { "X-Timezone": TZ },
    });
  });

  it("reads again each time it opens, showing the last answer meanwhile", async () => {
    const { wrapper } = createQueryWrapper();
    const open = () =>
      renderHook(() => useCoachMonth("2026-12", TZ), { wrapper });
    const first = open();
    await waitFor(() => expect(first.result.current.status).toBe("ready"));
    first.unmount();
    held["2026-12"] = [day("2026-12-15", 3)];
    const again = open();
    expect(again.result.current.days?.get("2026-12-15")?.meals).toBe(2);
    await waitFor(() =>
      expect(again.result.current.days?.get("2026-12-15")?.meals).toBe(3),
    );
  });

  it("says when it failed, and tries again", async () => {
    apiRequest.mockRejectedValueOnce(new Error("no"));
    const { wrapper } = createQueryWrapper();
    const { result } = renderHook(() => useCoachMonth("2026-12", TZ), {
      wrapper,
    });
    await waitFor(() => expect(result.current.status).toBe("failed"));
    act(() => result.current.retry());
    await waitFor(() => expect(result.current.status).toBe("ready"));
  });

  it("counts waiting for a connection as failed", async () => {
    onlineManager.setOnline(false);
    const { wrapper } = createQueryWrapper();
    const { result } = renderHook(() => useCoachMonth("2026-12", TZ), {
      wrapper,
    });
    await waitFor(() => expect(result.current.status).toBe("failed"));
    expect(apiRequest).not.toHaveBeenCalled();
  });
});

describe("useDayLines", () => {
  type Props = {
    months: string[];
    newest: object | undefined;
    away: boolean;
  };
  const setup = (initialProps: Props) => {
    const { wrapper } = createQueryWrapper();
    return renderHook(
      (p: Props) => useDayLines({ ...p, tz: TZ, today: TODAY }),
      { wrapper, initialProps },
    );
  };

  it("has the line of each day in the months asked for", async () => {
    const { result } = setup({
      months: ["2026-11", "2026-12"],
      newest: {},
      away: false,
    });
    await waitFor(() =>
      expect(result.current).toEqual({
        "2026-11-30": "1 meal logged",
        "2026-12-15": "2 meals logged",
      }),
    );
    expect(urls()).toHaveLength(2);
  });

  it("reads this month again after a change to the chat, and only it", async () => {
    const months = ["2026-11", "2026-12"];
    const view = setup({ months: [], newest: undefined, away: false });
    // The chat's first answer brings its months: one read each.
    const newest = {};
    view.rerender({ months, newest, away: false });
    await waitFor(() =>
      expect(Object.keys(view.result.current)).toHaveLength(2),
    );
    expect(urls()).toHaveLength(2);

    held["2026-12"] = [day("2026-12-15", 3)];
    view.rerender({ months, newest: {}, away: false });
    await waitFor(() =>
      expect(view.result.current["2026-12-15"]).toBe("3 meals logged"),
    );
    expect(urls().slice(2)).toEqual([url("2026-12")]);
  });

  it("reads every month again on the way back, as an old day can change", async () => {
    const props = { months: ["2026-11", "2026-12"], newest: {}, away: false };
    const view = setup(props);
    await waitFor(() => expect(urls()).toHaveLength(2));
    view.rerender({ ...props, away: true });
    held["2026-11"] = [];
    view.rerender(props);
    await waitFor(() =>
      expect(view.result.current).toEqual({ "2026-12-15": "2 meals logged" }),
    );
  });

  it("reads this month again on the way back from a sheet or a screen", async () => {
    const props = { months: ["2026-12"], newest: {}, away: false };
    const view = setup(props);
    await waitFor(() => expect(urls()).toHaveLength(1));
    view.rerender({ ...props, away: true });
    held["2026-12"] = [day("2026-12-15", 1)];
    expect(urls()).toHaveLength(1);
    view.rerender(props);
    await waitFor(() =>
      expect(view.result.current["2026-12-15"]).toBe("1 meal logged"),
    );
    expect(urls()).toHaveLength(2);
  });
});
