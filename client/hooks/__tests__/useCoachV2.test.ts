// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";

import { createQueryWrapper } from "../../../test/utils/query-wrapper";
import { useCoachV2 } from "../useCoachV2";

const { isEnabled, setEnabledInStorage } = vi.hoisted(() => ({
  isEnabled: vi.fn(),
  setEnabledInStorage: vi.fn(),
}));

vi.mock("@/lib/coach-v2-storage", () => ({
  isCoachV2Enabled: isEnabled,
  setCoachV2Enabled: setEnabledInStorage,
}));

beforeEach(() => {
  vi.clearAllMocks();
  isEnabled.mockResolvedValue(false);
});

async function mounted() {
  const { wrapper } = createQueryWrapper();
  const hook = renderHook(() => useCoachV2(), { wrapper });
  await waitFor(() => expect(isEnabled).toHaveBeenCalled());
  return hook;
}

describe("useCoachV2", () => {
  it("turns the switch on and reports the save worked", async () => {
    setEnabledInStorage.mockResolvedValue(true);
    const { result } = await mounted();

    let saved: boolean | undefined;
    await act(async () => {
      saved = await result.current.setEnabled(true);
    });

    expect(saved).toBe(true);
    expect(result.current.enabled).toBe(true);
  });

  it("puts the switch back and reports a failed save", async () => {
    setEnabledInStorage.mockResolvedValue(false);
    const { result } = await mounted();

    let saved: boolean | undefined;
    await act(async () => {
      saved = await result.current.setEnabled(true);
    });

    expect(saved).toBe(false);
    expect(result.current.enabled).toBe(false);
  });
});
