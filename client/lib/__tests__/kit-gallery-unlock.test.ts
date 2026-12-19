import { describe, it, expect, vi, beforeEach } from "vitest";

import {
  KIT_GALLERY_UNLOCK_KEY,
  KIT_UNLOCK_TAPS,
  KIT_UNLOCK_GAP_MS,
  INITIAL_TAP_STATE,
  countUnlockTap,
  isKitGalleryUnlocked,
  setKitGalleryUnlocked,
} from "../kit-gallery-unlock";

const mockAsyncStorage = vi.hoisted(() => ({
  getItem: vi.fn(),
  setItem: vi.fn(),
}));

vi.mock("@react-native-async-storage/async-storage", () => ({
  default: mockAsyncStorage,
}));

/** Taps `n` times, `gap` ms apart, from `start`; returns every result. */
function tapRun(n: number, gap: number, start = 1_000) {
  let state = INITIAL_TAP_STATE;
  const results = [];
  for (let i = 0; i < n; i++) {
    const r = countUnlockTap(state, start + i * gap);
    state = r.state;
    results.push(r);
  }
  return results;
}

describe("countUnlockTap", () => {
  it("fires on the seventh quick tap, and not before", () => {
    const results = tapRun(KIT_UNLOCK_TAPS, 300);
    expect(results.slice(0, -1).every((r) => !r.fired)).toBe(true);
    expect(results[results.length - 1].fired).toBe(true);
  });

  it("starts over after firing, so a second run of seven fires again", () => {
    const results = tapRun(KIT_UNLOCK_TAPS * 2, 300);
    expect(results.filter((r) => r.fired)).toHaveLength(2);
    expect(results[KIT_UNLOCK_TAPS - 1].fired).toBe(true);
    expect(results[KIT_UNLOCK_TAPS * 2 - 1].fired).toBe(true);
  });

  it("never fires when the taps are too far apart", () => {
    const results = tapRun(KIT_UNLOCK_TAPS * 3, KIT_UNLOCK_GAP_MS + 1);
    expect(results.some((r) => r.fired)).toBe(false);
  });

  it("a slow tap restarts the count", () => {
    let state = INITIAL_TAP_STATE;
    let now = 1_000;
    for (let i = 0; i < KIT_UNLOCK_TAPS - 1; i++) {
      state = countUnlockTap(state, now).state;
      now += 300;
    }
    // A pause, then this tap counts as the first again.
    now += KIT_UNLOCK_GAP_MS + 1;
    const restart = countUnlockTap(state, now);
    expect(restart.fired).toBe(false);
    expect(restart.state.count).toBe(1);
  });
});

describe("kit gallery unlock storage", () => {
  beforeEach(() => vi.clearAllMocks());

  it("is locked when nothing is saved or the read fails", async () => {
    mockAsyncStorage.getItem.mockResolvedValueOnce(null);
    expect(await isKitGalleryUnlocked()).toBe(false);
    mockAsyncStorage.getItem.mockRejectedValueOnce(new Error("disk"));
    expect(await isKitGalleryUnlocked()).toBe(false);
    expect(mockAsyncStorage.getItem).toHaveBeenCalledWith(
      KIT_GALLERY_UNLOCK_KEY,
    );
  });

  it("round-trips the unlock", async () => {
    mockAsyncStorage.setItem.mockResolvedValueOnce(undefined);
    expect(await setKitGalleryUnlocked(true)).toBe(true);
    expect(mockAsyncStorage.setItem).toHaveBeenCalledWith(
      KIT_GALLERY_UNLOCK_KEY,
      "true",
    );
    mockAsyncStorage.getItem.mockResolvedValueOnce("true");
    expect(await isKitGalleryUnlocked()).toBe(true);
  });

  it("reports a failed write instead of throwing", async () => {
    mockAsyncStorage.setItem.mockRejectedValueOnce(new Error("disk"));
    expect(await setKitGalleryUnlocked(false)).toBe(false);
  });
});
