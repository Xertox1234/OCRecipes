// @vitest-environment jsdom
import React from "react";
import { fireEvent, screen } from "@testing-library/react";
import { AccessibilityInfo, Platform } from "react-native";
import { renderComponent } from "../../../../test/utils/render-component";
import { InlineSettings } from "../InlineSettings";

const { impact } = vi.hoisted(() => ({ impact: vi.fn() }));
vi.mock("@/hooks/useHaptics", () => ({
  useHaptics: () => ({ impact, selection: vi.fn(), notification: vi.fn() }),
}));

// Accessibility audit 2026-11-06 M2: the appearance row has no live region,
// so its change must be announced on Android too, not only iOS.
describe("InlineSettings — appearance toggle announcement", () => {
  const originalOS = Platform.OS;
  let announce: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    announce = vi.spyOn(AccessibilityInfo, "announceForAccessibility");
  });

  afterEach(() => {
    announce.mockRestore();
    Platform.OS = originalOS;
  });

  it.each(["ios", "android"] as const)(
    "announces the new appearance on %s",
    (os) => {
      Platform.OS = os;
      const onThemeToggle = vi.fn();
      renderComponent(
        <InlineSettings
          themePreference="system"
          onThemeToggle={onThemeToggle}
          onDietaryProfile={vi.fn()}
          accent="orange"
          onAccentChange={vi.fn()}
        />,
      );

      fireEvent.click(screen.getByLabelText("Appearance: System"));

      expect(onThemeToggle).toHaveBeenCalledTimes(1);
      expect(announce).toHaveBeenCalledWith("Appearance changed to Light");
    },
  );
});

describe("InlineSettings — colour", () => {
  it("comes right after Appearance and reports the pick", () => {
    const onAccentChange = vi.fn();
    renderComponent(
      <InlineSettings
        themePreference="system"
        onThemeToggle={vi.fn()}
        onDietaryProfile={vi.fn()}
        accent="orange"
        onAccentChange={onAccentChange}
      />,
    );
    const stops = [
      ...document.querySelectorAll('[role="button"], button, [role="radio"]'),
    ].map((el) => el.getAttribute("aria-label"));
    const appearance = stops.indexOf("Appearance: System");
    expect(appearance).toBeGreaterThanOrEqual(0);
    expect(stops[appearance + 1]).toBe("Original orange");

    fireEvent.click(screen.getByRole("radio", { name: "Blueberry" }));
    expect(onAccentChange).toHaveBeenCalledWith("blueberry");
  });
});

describe("InlineSettings — family planning rows", () => {
  const baseProps = {
    themePreference: "system" as const,
    onThemeToggle: vi.fn(),
    onDietaryProfile: vi.fn(),
    accent: "orange" as const,
    onAccentChange: vi.fn(),
  };
  const family = {
    visible: true,
    value: false,
    disabled: false,
    locked: false,
    onToggle: vi.fn(),
    showFamilyRow: false,
    onOpenProfiles: vi.fn(),
  };

  beforeEach(() => vi.clearAllMocks());

  it("shows no family row without the family prop, or while it is hidden", () => {
    const { unmount } = renderComponent(<InlineSettings {...baseProps} />);
    expect(screen.queryByRole("switch")).toBeNull();
    unmount();
    renderComponent(
      <InlineSettings {...baseProps} family={{ ...family, visible: false }} />,
    );
    expect(screen.queryByRole("switch")).toBeNull();
    expect(screen.queryByLabelText("Family")).toBeNull();
  });

  it("renders a named switch that reports the new value, and reads its state", () => {
    const onToggle = vi.fn();
    renderComponent(
      <InlineSettings {...baseProps} family={{ ...family, onToggle }} />,
    );
    const toggle = screen.getByRole("switch", { name: "Plan for my family" });
    expect(toggle.getAttribute("aria-checked")).toBe("false");

    fireEvent.click(toggle);
    expect(onToggle).toHaveBeenCalledWith(true);
  });

  it.each([
    { locked: true, buzzes: 0 },
    { locked: false, buzzes: 1 },
  ])(
    "leaves the buzz to the upgrade page while locked ($locked)",
    ({ locked, buzzes }) => {
      const onToggle = vi.fn();
      renderComponent(
        <InlineSettings
          {...baseProps}
          family={{ ...family, locked, onToggle }}
        />,
      );
      fireEvent.click(
        screen.getByRole("switch", { name: "Plan for my family" }),
      );
      expect(onToggle).toHaveBeenCalledExactlyOnceWith(true);
      expect(impact).toHaveBeenCalledTimes(buzzes);
    },
  );

  // The row is the switch, so its label needs no hiding. A hidden wrapper
  // View around it (#2202) left the receipt camera screen with
  // no accessibility elements on iOS after a sign-out from this screen.
  it("keeps the row to one stop without a hidden wrapper View", () => {
    renderComponent(<InlineSettings {...baseProps} family={family} />);
    const label = screen.getByText("Plan for my family");
    expect(label.closest('[aria-hidden="true"]')).toBeNull();
    expect(
      screen
        .getByRole("switch", { name: "Plan for my family" })
        .contains(label),
    ).toBe(true);
    expect(
      screen
        .getByRole("switch", { name: "Plan for my family" })
        .closest('[aria-hidden="true"]'),
    ).toBeNull();
  });

  it("disables the switch while the change is saving", () => {
    renderComponent(
      <InlineSettings
        {...baseProps}
        family={{ ...family, value: true, disabled: true }}
      />,
    );
    const toggle = screen.getByRole("switch", {
      name: "Plan for my family",
    }) as HTMLButtonElement;
    expect(toggle.getAttribute("aria-checked")).toBe("true");
    expect(toggle.disabled).toBe(true);
  });

  it("shows the Family row only when asked, and it opens the list", () => {
    const onOpenProfiles = vi.fn();
    const { unmount } = renderComponent(
      <InlineSettings {...baseProps} family={family} />,
    );
    expect(screen.queryByRole("button", { name: "Family" })).toBeNull();
    unmount();

    renderComponent(
      <InlineSettings
        {...baseProps}
        family={{ ...family, showFamilyRow: true, onOpenProfiles }}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Family" }));
    expect(onOpenProfiles).toHaveBeenCalledTimes(1);
  });
});
