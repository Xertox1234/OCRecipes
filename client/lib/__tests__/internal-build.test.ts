import { describe, expect, it, vi } from "vitest";

vi.mock("expo-updates", () => ({ channel: null }));

import { isInternalBuild } from "../internal-build";

describe("isInternalBuild", () => {
  it("is true in a development build", () => {
    expect(isInternalBuild(true, null)).toBe(true);
  });

  it("is true in a preview build", () => {
    expect(isInternalBuild(false, "preview")).toBe(true);
  });

  it("is false in a store build", () => {
    expect(isInternalBuild(false, "production")).toBe(false);
  });

  it("is false when there is no channel outside development", () => {
    expect(isInternalBuild(false, null)).toBe(false);
  });
});
