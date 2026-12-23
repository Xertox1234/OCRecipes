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
    // The hook hears of a new value a moment after it is stored.
    await waitFor(() => expect(result.current.enabled).toBe(true));
  });

  it("puts the switch back and reports a failed save", async () => {
    setEnabledInStorage.mockResolvedValue(false);
    // The read after the failure never ends: it would hide a missing roll-back.
    isEnabled.mockResolvedValueOnce(false);
    isEnabled.mockReturnValue(new Promise<boolean>(() => undefined));
    const { result } = await mounted();

    let saved: boolean | undefined;
    await act(async () => {
      saved = await result.current.setEnabled(true);
    });

    expect(saved).toBe(false);
    expect(result.current.enabled).toBe(false);
  });

  it("keeps the choice when the first read ends after it", async () => {
    let finishRead: (on: boolean) => void = () => undefined;
    isEnabled.mockReturnValueOnce(
      new Promise<boolean>((resolve) => (finishRead = resolve)),
    );
    setEnabledInStorage.mockResolvedValue(true);
    const { result } = await mounted();

    await act(async () => {
      await result.current.setEnabled(true);
    });
    await waitFor(() => expect(result.current.enabled).toBe(true));
    await act(async () => {
      finishRead(false);
      await new Promise((resolve) => setTimeout(resolve, 20));
    });

    expect(result.current.enabled).toBe(true);
  });

  it("goes back to the saved value when a save fails before it was read", async () => {
    isEnabled.mockReturnValueOnce(new Promise<boolean>(() => undefined));
    isEnabled.mockResolvedValue(true);
    setEnabledInStorage.mockResolvedValue(false);
    const { result } = await mounted();

    await act(async () => {
      await result.current.setEnabled(false);
    });

    await waitFor(() => expect(result.current.enabled).toBe(true));
  });
});
