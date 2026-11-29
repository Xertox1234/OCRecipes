import { describe, it, expect } from "vitest";
import { showRemindersLoading } from "../CoachRemindersScreen-utils";

describe("showRemindersLoading", () => {
  // TanStack Query v5: a first fetch started offline is fetchStatus "paused",
  // so isLoading is false and isError is false — with no data yet.
  it("is true for a first fetch paused offline (pending, no data, no error)", () => {
    expect(
      showRemindersLoading({
        data: undefined,
        isLoading: false,
        isError: false,
      }),
    ).toBe(true);
  });

  it("is true while the first fetch is running", () => {
    expect(
      showRemindersLoading({
        data: undefined,
        isLoading: true,
        isError: false,
      }),
    ).toBe(true);
  });

  it("is false once the settings have loaded", () => {
    expect(
      showRemindersLoading({
        data: { reminderMutes: {} },
        isLoading: false,
        isError: false,
      }),
    ).toBe(false);
  });

  it("is false when the read failed, so the error state shows", () => {
    expect(
      showRemindersLoading({
        data: undefined,
        isLoading: false,
        isError: true,
      }),
    ).toBe(false);
  });
});
