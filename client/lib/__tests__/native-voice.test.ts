import { describe, expect, it } from "vitest";

import { hasNativeVoiceModules } from "../native-voice";

describe("hasNativeVoiceModules", () => {
  it("is true when both native modules are in the binary", () => {
    expect(hasNativeVoiceModules({ WebRTCModule: {}, InCallManager: {} })).toBe(
      true,
    );
  });

  it("is false in a build without WebRTC", () => {
    expect(hasNativeVoiceModules({ InCallManager: {} })).toBe(false);
    expect(
      hasNativeVoiceModules({ WebRTCModule: null, InCallManager: {} }),
    ).toBe(false);
  });

  it("is false in a build without the in-call manager", () => {
    expect(hasNativeVoiceModules({ WebRTCModule: {} })).toBe(false);
  });

  it("is false in a build with neither", () => {
    expect(hasNativeVoiceModules({})).toBe(false);
  });
});
