import { describe, it, expect, vi, beforeEach } from "vitest";

import {
  COACH_V2_STORAGE_KEY,
  isCoachV2Enabled,
  mainTabsLayout,
  setCoachV2Enabled,
} from "../coach-v2-storage";

const mockAsyncStorage = vi.hoisted(() => ({
  getItem: vi.fn(),
  setItem: vi.fn(),
}));

vi.mock("@react-native-async-storage/async-storage", () => ({
  default: mockAsyncStorage,
}));

describe("coach-v2-storage", () => {
  beforeEach(() => vi.clearAllMocks());

  it("is off when nothing is saved or the read fails", async () => {
    mockAsyncStorage.getItem.mockResolvedValueOnce(null);
    expect(await isCoachV2Enabled()).toBe(false);
    mockAsyncStorage.getItem.mockRejectedValueOnce(new Error("disk"));
    expect(await isCoachV2Enabled()).toBe(false);
    expect(mockAsyncStorage.getItem).toHaveBeenCalledWith(COACH_V2_STORAGE_KEY);
  });

  it("round-trips the switch", async () => {
    await setCoachV2Enabled(true);
    expect(mockAsyncStorage.setItem).toHaveBeenCalledWith(
      COACH_V2_STORAGE_KEY,
      "true",
    );
    mockAsyncStorage.getItem.mockResolvedValueOnce("true");
    expect(await isCoachV2Enabled()).toBe(true);
  });

  it("never throws on a failed write", async () => {
    mockAsyncStorage.setItem.mockRejectedValueOnce(new Error("disk"));
    await expect(setCoachV2Enabled(false)).resolves.toBe(false);
  });
});

describe("mainTabsLayout", () => {
  it("leaves today's tabs exactly as they are with the switch off", () => {
    expect(mainTabsLayout(false)).toEqual({
      startOnCoach: false,
      tabBarHidden: false,
      sheetLocked: false,
    });
  });

  it("starts on the Coach, hides the tab bar and locks the sheet open with it on", () => {
    expect(mainTabsLayout(true)).toEqual({
      startOnCoach: true,
      tabBarHidden: true,
      sheetLocked: true,
    });
  });
});
