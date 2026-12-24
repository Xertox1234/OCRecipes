// @vitest-environment jsdom
/**
 * H4 (2026-06-03 full audit): BeveragePickerSheet announces error state
 * transitions to VoiceOver on iOS, and exposes an assertive live region for
 * Android (where the imperative announce is suppressed to avoid double-announce).
 * See docs/rules/accessibility.md.
 */
import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { screen, fireEvent, act } from "@testing-library/react";
import * as RN from "react-native";
import { renderComponent } from "../../../test/utils/render-component";
import { BeveragePickerSheet } from "../BeveragePickerSheet";
import type { BeverageSheetOptions } from "@/hooks/useBeverageSheet";
import type { BottomSheetModal } from "@gorhom/bottom-sheet";
import { ApiError } from "@/lib/api-error";

// useSheetBackHandler calls useIsFocused (@react-navigation/native), which
// needs a NavigationContainer ancestor the plain renderComponent() wrapper
// doesn't provide — mock it directly rather than pull in a real container.
vi.mock("@react-navigation/native", () => ({
  useIsFocused: () => true,
}));

const { mockSpeech, mockApi, mockInvalidate, mockToast } = vi.hoisted(() => ({
  mockToast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
  mockApi: vi.fn(),
  mockInvalidate: vi.fn(),
  mockSpeech: {
    value: {
      isListening: false,
      transcript: "",
      isFinal: false,
      volume: 0,
      error: null as string | null,
    },
  },
}));

vi.mock("@/lib/query-client", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  apiRequest: mockApi,
}));
vi.mock("@/context/ToastContext", () => ({ useToast: () => mockToast }));
vi.mock("@/lib/food-log-invalidation", () => ({
  invalidateFoodLogQueries: mockInvalidate,
}));

vi.mock("@/hooks/useSpeechToText", () => ({
  useSpeechToText: () => ({
    ...mockSpeech.value,
    startListening: vi.fn(),
    stopListening: vi.fn(),
  }),
}));

// Expected error message from the calorie validation branch
// (MAX_CUSTOM_CALORIES = 5000, defined in BeveragePickerSheet.tsx)
const CALORIE_ERROR = "Calories must be between 0 and 5000";

function renderSheet() {
  const sheetRef = { current: null } as React.RefObject<null>;
  const optionsRef: React.RefObject<BeverageSheetOptions | null> = {
    current: { mealType: null, onLogged: vi.fn() },
  };
  return renderComponent(
    <BeveragePickerSheet sheetRef={sheetRef} optionsRef={optionsRef} />,
  );
}

/**
 * Drive the sheet into the error state via the synchronous calorie-validation
 * path (no network involved):
 *   1. Press "Custom beverage" → step = "custom"
 *   2. Enter an out-of-range calorie value ("9999")
 *   3. Press "Next" → step = "size"
 *   4. Press a size button → logBeverage fires the validation and sets error
 */
function triggerCalorieError() {
  fireEvent.click(screen.getByRole("button", { name: /custom beverage/i }));

  const input = screen.getByLabelText("Drink or calories");
  fireEvent.change(input, { target: { value: "9999" } });

  fireEvent.click(
    screen.getByRole("button", { name: /continue to size selection/i }),
  );

  // Click the first size button ("Small") to trigger logBeverage
  fireEvent.click(
    screen
      .getAllByRole("button")
      .find((b) => b.getAttribute("aria-label")?.includes("Small"))!,
  );
}

describe("BeveragePickerSheet — error announce gating (H4)", () => {
  const originalPlatformOS = RN.Platform.OS;
  let announceSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    announceSpy = vi.spyOn(RN.AccessibilityInfo, "announceForAccessibility");
  });

  afterEach(() => {
    RN.Platform.OS = originalPlatformOS;
    announceSpy.mockRestore();
  });

  it("renders the error with an assertive live region for Android", () => {
    RN.Platform.OS = "android";
    renderSheet();
    triggerCalorieError();

    const errorText = screen.getByText(CALORIE_ERROR);
    // accessibilityLiveRegion="assertive" is on the parent View, not the text
    const liveRegionEl =
      errorText.closest("[aria-live]") ?? errorText.parentElement;
    expect(liveRegionEl?.getAttribute("aria-live")).toBe("assertive");
  });

  it("announces the error to VoiceOver on iOS", () => {
    RN.Platform.OS = "ios";
    renderSheet();
    triggerCalorieError();

    expect(announceSpy).toHaveBeenCalledWith(CALORIE_ERROR);
  });

  it("does not announce the error on Android (live region handles it)", () => {
    RN.Platform.OS = "android";
    renderSheet();
    triggerCalorieError();

    expect(announceSpy).not.toHaveBeenCalledWith(CALORIE_ERROR);
  });
});

describe("BeveragePickerSheet — iOS a11y-leaf fix", () => {
  it("passes accessible={false} to the sheet (prevents the iOS a11y-leaf collapse; jsdom cannot verify the native effect)", () => {
    // On new-arch iOS, @gorhom/bottom-sheet's default accessible=true makes the
    // wrapper an accessibility LEAF, hiding this sheet's content from
    // VoiceOver AND Maestro (jsdom renders children plainly and cannot see
    // the native leaf-collapse — this only pins that the prop is passed). See
    // docs/solutions/logic-errors/
    // gorhom-bottomsheetmodal-collapses-a11y-subtree-on-ios-2026-09-05.md.
    renderSheet();
    expect(
      screen.getByTestId("bottom-sheet-modal").getAttribute("data-accessible"),
    ).toBe("false");
  });
});

describe("BeveragePickerSheet — voice input errors", () => {
  afterEach(() => {
    mockSpeech.value = { ...mockSpeech.value, error: null };
  });

  it("shows each new voice error once; the sheet's own clear removes it", () => {
    const sheetRef = { current: null } as React.RefObject<null>;
    const optionsRef: React.RefObject<BeverageSheetOptions | null> = {
      current: { mealType: null, onLogged: vi.fn() },
    };
    const ui = () => (
      <BeveragePickerSheet sheetRef={sheetRef} optionsRef={optionsRef} />
    );
    const { rerender } = renderComponent(ui());
    fireEvent.click(screen.getByRole("button", { name: /custom beverage/i }));

    mockSpeech.value = { ...mockSpeech.value, error: "Microphone is off" };
    rerender(ui());
    expect(screen.getByText("Microphone is off")).toBeTruthy();

    // Back clears the sheet's error; the same voice error must not return.
    fireEvent.click(screen.getByLabelText("Go back"));
    rerender(ui());
    expect(screen.queryByText("Microphone is off")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /custom beverage/i }));
    mockSpeech.value = { ...mockSpeech.value, error: "No speech heard" };
    rerender(ui());
    expect(screen.getByText("No speech heard")).toBeTruthy();
  });
});

/** A request the test settles by hand. */
function deferred() {
  let resolve!: () => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe("BeveragePickerSheet — logging", () => {
  beforeEach(() => {
    mockApi.mockReset();
    mockInvalidate.mockReset();
    mockToast.error.mockReset();
  });

  function renderLogSheet() {
    const sheetRef = React.createRef<BottomSheetModal>();
    const onLogged = vi.fn();
    renderComponent(
      <BeveragePickerSheet
        sheetRef={sheetRef}
        optionsRef={{ current: { mealType: null, onLogged } }}
      />,
    );
    return { close: () => act(() => sheetRef.current!.dismiss()), onLogged };
  }

  /** Water has no extras step, so a size press logs it. */
  async function logWater() {
    fireEvent.click(screen.getByRole("button", { name: "Water" }));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /^Small/ }));
    });
  }

  it("shows the enter-calories advice when the server found no nutrition data", async () => {
    mockApi.mockRejectedValue(
      new ApiError("422: {}", "NUTRITION_LOOKUP_FAILED", 422),
    );
    renderLogSheet();
    await logWater();
    expect(screen.getByText(/enter its calories instead/)).toBeTruthy();
    // The open sheet says it; a toast too would say it twice.
    expect(mockToast.error).not.toHaveBeenCalled();
    expect(screen.queryByText(/Network error/)).toBeNull();
  });

  it("logs, reports the drink and closes", async () => {
    mockApi.mockResolvedValue(undefined);
    const { onLogged } = renderLogSheet();
    await logWater();
    expect(onLogged).toHaveBeenCalledWith("Water", "small");
    // Closed: back on the first step.
    expect(screen.getByText("Add a Beverage")).toBeTruthy();
  });

  it("a log that finishes after the sheet was closed leaves the reopened sheet alone, but still counts the drink", async () => {
    const request = deferred();
    mockApi.mockReturnValue(request.promise);
    const { close, onLogged } = renderLogSheet();
    await logWater();
    close();

    // Reopened, and halfway through another drink.
    fireEvent.click(screen.getByRole("button", { name: "Water" }));
    expect(screen.getByText("Select Size")).toBeTruthy();
    await act(async () => request.resolve());

    expect(screen.getByText("Select Size")).toBeTruthy();
    // The server saved it, so the totals refresh and the screen confirms it.
    expect(mockInvalidate).toHaveBeenCalledTimes(1);
    expect(onLogged).toHaveBeenCalledWith("Water", "small");
  });

  it("a log that fails after the sheet was closed says so in a toast and does not touch a newer log", async () => {
    const first = deferred();
    const second = deferred();
    mockApi
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);
    const { close } = renderLogSheet();
    await logWater();
    close();
    await logWater();
    await act(async () =>
      first.reject(new TypeError("Network request failed")),
    );

    expect(screen.queryByText(/Network error/)).toBeNull();
    expect(screen.getByText("Logging beverage...")).toBeTruthy();
    expect(mockToast.error).toHaveBeenCalledTimes(1);
    expect(mockToast.error).toHaveBeenCalledWith(
      "Water wasn't logged. Please try again.",
    );
  });

  it("a duplicate refused after the sheet was closed stays quiet, since the first request is still saving it", async () => {
    const request = deferred();
    mockApi.mockReturnValue(request.promise);
    const { close } = renderLogSheet();
    await logWater();
    close();
    await act(async () =>
      request.reject(new ApiError("409: {}", "REQUEST_IN_FLIGHT", 409)),
    );

    expect(mockToast.error).not.toHaveBeenCalled();
  });
});
