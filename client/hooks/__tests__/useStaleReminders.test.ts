// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import { AppState } from "react-native";

import { useStaleReminders } from "../useStaleReminders";

const { cancelStaleReminders, notes, asked } = vi.hoisted(() => ({
  cancelStaleReminders: vi.fn(async () => {}),
  notes: { value: {} as { data?: { id: number }[]; isSuccess: boolean } },
  asked: vi.fn(),
}));
vi.mock("@/hooks/useNotebookNotifications", () => ({
  useNotebookNotifications: () => ({ cancelStaleReminders }),
}));
vi.mock("@/hooks/useNotebook", () => ({
  useNotebookEntries: (opts: unknown, enabled: boolean) => {
    asked(opts, enabled);
    return notes.value;
  },
}));

beforeEach(() => {
  vi.clearAllMocks();
  notes.value = { data: [{ id: 3 }, { id: 8 }], isSuccess: true };
});

describe("useStaleReminders", () => {
  it("keeps only the phone reminders of commitments still open", () => {
    renderHook(() => useStaleReminders(true));
    expect(asked).toHaveBeenCalledWith(
      { type: "commitment", status: "active" },
      true,
    );
    expect(cancelStaleReminders).toHaveBeenCalledExactlyOnceWith([3, 8]);
  });

  it("cancels nothing while the list isn't known", () => {
    notes.value = { data: undefined, isSuccess: false };
    renderHook(() => useStaleReminders(true));
    expect(cancelStaleReminders).not.toHaveBeenCalled();
  });

  it("asks for nothing without the notebook", () => {
    notes.value = { data: undefined, isSuccess: false };
    renderHook(() => useStaleReminders(false));
    expect(asked).toHaveBeenLastCalledWith(expect.anything(), false);
    expect(cancelStaleReminders).not.toHaveBeenCalled();
  });

  it("looks again when the app comes back", () => {
    const listen = vi.spyOn(AppState, "addEventListener");
    renderHook(() => useStaleReminders(true));
    const onChange = listen.mock.calls.at(-1)?.[1] as (s: string) => void;
    onChange("background");
    expect(cancelStaleReminders).toHaveBeenCalledTimes(1);
    onChange("active");
    expect(cancelStaleReminders).toHaveBeenCalledTimes(2);
  });
});
