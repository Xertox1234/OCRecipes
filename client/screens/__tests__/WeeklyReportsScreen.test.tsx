// @vitest-environment jsdom
//
// Coach chat audit 2026-11-24 L33: the weekly-report settings switches showed
// ON while the settings loaded, sat disabled and ON for good when the load
// failed (no message, no retry), and the push switch was dimmed whenever the
// report was off with nothing saying why.
import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, screen } from "@testing-library/react";
import { renderComponent } from "../../../test/utils/render-component";
import { reactProps } from "../../../test/utils/react-props";
import WeeklyReportsScreen from "../WeeklyReportsScreen";

const { settings, update, list } = vi.hoisted(() => ({
  list: { isError: false },
  settings: {
    value: {
      data: undefined as
        | { reportEnabled: boolean; pushEnabled: boolean }
        | undefined,
      isLoading: true,
      isError: false,
      refetch: vi.fn(),
    },
  },
  update: {
    value: {
      mutate: vi.fn(),
      isPending: false,
      variables: undefined as
        | Partial<{ reportEnabled: boolean; pushEnabled: boolean }>
        | undefined,
    },
  },
}));

vi.mock("@/hooks/useWeeklyReports", () => ({
  useWeeklyReports: () => ({
    data: { reports: [], trends: [] },
    isError: list.isError,
    refetch: vi.fn(),
  }),
  useWeeklyReport: () => ({ data: undefined }),
  useWeeklyReportSettings: () => settings.value,
  useUpdateWeeklyReportSettings: () => update.value,
}));
vi.mock("@/components/weekly-report/TrendsCard", () => ({
  TrendsCard: () => null,
}));
vi.mock("@react-navigation/native", () => ({
  useNavigation: () => ({ navigate: vi.fn() }),
}));
vi.mock("@/context/ToastContext", () => ({
  useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }),
}));

const loaded = (data: { reportEnabled: boolean; pushEnabled: boolean }) => ({
  data,
  isLoading: false,
  isError: false,
  refetch: vi.fn(),
});

function switchOf(name: string) {
  return screen.getByRole("switch", { name }) as HTMLButtonElement;
}
const isOn = (name: string) =>
  switchOf(name).getAttribute("aria-checked") === "true";

beforeEach(() => {
  list.isError = false;
  settings.value = {
    data: undefined,
    isLoading: true,
    isError: false,
    refetch: vi.fn(),
  };
  update.value = { mutate: vi.fn(), isPending: false, variables: undefined };
});

describe("WeeklyReportsScreen — settings", () => {
  it("shows a loading state, not switches that read on", () => {
    renderComponent(<WeeklyReportsScreen />);
    expect(screen.queryAllByRole("switch")).toHaveLength(0);
    // The ActivityIndicator mock passes the label through unmapped.
    expect(reactProps(screen.getByRole("progressbar")).accessibilityLabel).toBe(
      "Loading report settings",
    );
  });

  it("says the load failed and offers a retry", () => {
    const refetch = vi.fn();
    settings.value = {
      data: undefined,
      isLoading: false,
      isError: true,
      refetch,
    };
    renderComponent(<WeeklyReportsScreen />);
    expect(screen.queryAllByRole("switch")).toHaveLength(0);
    expect(
      screen.getByText("Couldn't load your report settings."),
    ).toBeTruthy();
    fireEvent.click(
      screen.getByRole("button", { name: "Retry loading report settings" }),
    );
    expect(refetch).toHaveBeenCalled();
  });

  it("shows the saved values once loaded", () => {
    settings.value = loaded({ reportEnabled: true, pushEnabled: false });
    renderComponent(<WeeklyReportsScreen />);
    expect(isOn("Weekly report")).toBe(true);
    expect(isOn("Push notification")).toBe(false);
  });

  it("says why the push switch is off-limits while the report is off", () => {
    settings.value = loaded({ reportEnabled: false, pushEnabled: true });
    renderComponent(<WeeklyReportsScreen />);
    const push = switchOf(
      "Push notification, Turn on the weekly report first.",
    );
    expect(push.disabled).toBe(true);
    expect(push.getAttribute("aria-hint")).toBeNull();
    expect(screen.getByText("Turn on the weekly report first.")).toBeTruthy();
  });

  it("gives each switch row one screen-reader stop", () => {
    settings.value = loaded({ reportEnabled: true, pushEnabled: false });
    renderComponent(<WeeklyReportsScreen />);
    expect(screen.getAllByRole("switch")).toHaveLength(2);
    expect(
      switchOf("Weekly report").contains(screen.getByText("Weekly report")),
    ).toBe(true);
    expect(
      switchOf("Weekly report").closest('[aria-hidden="true"]'),
    ).toBeNull();
    expect(switchOf("Push notification").getAttribute("aria-hint")).toBe(
      "Tell me when it's ready. Reports still save here when off",
    );
  });

  it("shows a change being saved at its new value", () => {
    settings.value = loaded({ reportEnabled: true, pushEnabled: true });
    update.value = {
      mutate: vi.fn(),
      isPending: true,
      variables: { pushEnabled: false },
    };
    renderComponent(<WeeklyReportsScreen />);
    expect(isOn("Push notification")).toBe(false);
    expect(isOn("Weekly report")).toBe(true);
  });
});

// Accessibility audit 2026-11-21: the reports-list load error was plain text.
describe("WeeklyReportsScreen — reports list load failure", () => {
  it("says the load failed as an alert and offers a retry", () => {
    list.isError = true;
    settings.value = loaded({ reportEnabled: true, pushEnabled: false });
    renderComponent(<WeeklyReportsScreen />);
    expect(screen.getByRole("alert").textContent).toContain(
      "Couldn't load your reports.",
    );
    expect(
      screen.getByRole("button", { name: "Retry loading your reports" }),
    ).toBeTruthy();
  });
});
