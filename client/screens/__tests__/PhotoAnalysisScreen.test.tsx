// @vitest-environment jsdom
//
// P2-2026-09-23 (M15): PhotoAnalysisScreen's loading skeleton must be one
// hidden region (both platforms) with a delayed announce, not a container
// whose own accessibilityLabel is hidden along with the decorative boxes.
// No test file existed for this screen before this todo — this covers only
// the `isAnalyzing` loading branch, which reads `loadingText` off
// `usePhotoAnalysis` (everything else destructures as `undefined`, matching
// the branch's actual usage — see PhotoAnalysisScreen.tsx:394-461).
//
// `react-native-safe-area-context` and `@react-navigation/elements` (the
// source of `useHeaderHeight`) are globally aliased (vitest.config.mts) —
// only navigation/route and the screen's own data hook need a local mock.
import React from "react";
import { AccessibilityInfo } from "react-native";
import { act, fireEvent, screen } from "@testing-library/react";
import * as RN from "react-native";
import { renderComponent } from "../../../test/utils/render-component";
import { reactProps } from "../../../test/utils/react-props";
import PhotoAnalysisScreen from "../PhotoAnalysisScreen";
import { FadeInUp } from "react-native-reanimated";
import { listStaggerMaxIndex } from "@/constants/animations";

const { mockUsePhotoAnalysis } = vi.hoisted(() => ({
  mockUsePhotoAnalysis: vi.fn(),
}));

vi.mock("@react-navigation/native", () => ({
  useNavigation: () => ({ navigate: vi.fn(), goBack: vi.fn() }),
  useRoute: () => ({
    params: { imageUri: "file:///test.jpg", intent: "log" },
  }),
}));

// RecipeGenerationModal is mounted unconditionally and its background
// generation hook needs the toast provider; stub it (the sheet has its own
// tests).
vi.mock("@/hooks/useGenerateRecipeInBackground", () => ({
  useGenerateRecipeInBackground: () => ({ start: vi.fn() }),
}));

vi.mock("@/hooks/usePhotoAnalysis", () => ({
  usePhotoAnalysis: mockUsePhotoAnalysis,
}));

function renderLoading() {
  mockUsePhotoAnalysis.mockReturnValue({
    isAnalyzing: true,
    loadingText: "Analyzing your photo...",
  });
  return renderComponent(<PhotoAnalysisScreen />);
}

describe("PhotoAnalysisScreen — loading skeleton screen-reader signal", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.runOnlyPendingTimers();
    vi.useRealTimers();
  });

  it("renders the loading text passed through from the hook", () => {
    renderLoading();
    expect(screen.getByText("Analyzing your photo...")).toBeDefined();
  });

  it("hides the skeleton region from screen readers as one unit", () => {
    renderLoading();
    const region = screen.getByTestId("photo-analysis-loading-skeleton");
    expect(region.getAttribute("aria-hidden")).toBe("true");
  });

  // Fails on main: today the region itself carries `accessibilityLabel=
  // "Loading..."` alongside `accessibilityElementsHidden`, which hides the
  // label along with the decorative boxes on iOS.
  it("does not carry its own hidden Loading label", () => {
    renderLoading();
    expect(screen.queryByLabelText("Loading...")).toBeNull();
  });

  it("does not announce Loading synchronously, then announces it once after the modal-present delay", () => {
    const announceSpy = vi.spyOn(
      RN.AccessibilityInfo,
      "announceForAccessibility",
    );
    try {
      renderLoading();

      expect(announceSpy).not.toHaveBeenCalledWith("Loading");

      vi.advanceTimersByTime(500);

      expect(announceSpy).toHaveBeenCalledExactlyOnceWith("Loading");
    } finally {
      announceSpy.mockRestore();
    }
  });

  it("does not announce a stale Loading when loading ends before the delay elapses", () => {
    const announceSpy = vi.spyOn(
      RN.AccessibilityInfo,
      "announceForAccessibility",
    );
    try {
      const { rerender } = renderLoading();
      vi.advanceTimersByTime(200);
      // Minimal empty-results shape: the screen's only early return is
      // isAnalyzing, so the results branch needs its collections present.
      mockUsePhotoAnalysis.mockReturnValue({
        isAnalyzing: false,
        loadingText: "Analyzing your photo...",
        foods: [],
        selectedFoods: [],
        selectedItems: new Set(),
        prepMethods: {},
        totals: { calories: 0, protein: 0, carbs: 0, fat: 0 },
        error: null,
        BeverageSheet: () => null,
        haptics: { impact: vi.fn(), notification: vi.fn(), selection: vi.fn() },
      });
      rerender(<PhotoAnalysisScreen />);
      vi.advanceTimersByTime(500);

      expect(announceSpy).not.toHaveBeenCalledWith("Loading");
    } finally {
      announceSpy.mockRestore();
    }
  });

  it("cancels the pending Loading announce if the screen unmounts before the delay elapses", () => {
    const announceSpy = vi.spyOn(
      RN.AccessibilityInfo,
      "announceForAccessibility",
    );
    try {
      const { unmount } = renderLoading();
      unmount();
      vi.advanceTimersByTime(500);

      expect(announceSpy).not.toHaveBeenCalledWith("Loading");
    } finally {
      announceSpy.mockRestore();
    }
  });
});

// The food cards slide in one after another, then the totals card. Both
// delays are capped, so a photo with many foods never leaves the totals card
// waiting long after the last visible item.
describe("PhotoAnalysisScreen — capped card entrance", () => {
  it("caps the item delays and the totals card delay together", () => {
    const delaySpy = vi.spyOn(FadeInUp, "delay");
    const count = listStaggerMaxIndex + 5;
    const foods = Array.from({ length: count }, (_, i) => ({
      name: `Food ${i}`,
      quantity: "1 cup",
      confidence: 0.9,
      nutrition: null,
    }));
    mockUsePhotoAnalysis.mockReturnValue({
      isAnalyzing: false,
      loadingText: "",
      analysisResult: { foods, overallConfidence: 0.9 },
      showNutrition: true,
      foods,
      selectedFoods: foods,
      selectedItems: new Set(),
      prepMethods: {},
      prepLoading: {},
      totals: { calories: 0, protein: 0, carbs: 0, fat: 0 },
      error: null,
      BeverageSheet: () => null,
      haptics: { impact: vi.fn(), notification: vi.fn(), selection: vi.fn() },
    });
    renderComponent(<PhotoAnalysisScreen />);

    // The screen computes the totals delay before its item cards render, so
    // compare as a sorted multiset: count item cards + one totals card.
    const delays = delaySpy.mock.calls
      .map(([d]) => d as number)
      .sort((a, b) => a - b);
    const expected = [
      ...Array.from(
        { length: count },
        (_, i) => Math.min(i, listStaggerMaxIndex) * 100,
      ),
      listStaggerMaxIndex * 100 + 100,
    ].sort((a, b) => a - b);
    expect(delays).toEqual(expected);
    delaySpy.mockRestore();
  });
});

describe("PhotoAnalysisScreen — edit field labels", () => {
  it('floats "Food" and "Quantity" on the edit fields, with example placeholders', () => {
    const foods = [
      { name: "Rice", quantity: "1 cup", confidence: 0.9, nutrition: null },
    ];
    mockUsePhotoAnalysis.mockReturnValue({
      isAnalyzing: false,
      loadingText: "",
      analysisResult: { foods, overallConfidence: 0.9 },
      showNutrition: true,
      foods,
      selectedFoods: foods,
      selectedItems: new Set(),
      prepMethods: {},
      prepLoading: {},
      totals: { calories: 0, protein: 0, carbs: 0, fat: 0 },
      error: null,
      BeverageSheet: () => null,
      haptics: { impact: vi.fn(), notification: vi.fn(), selection: vi.fn() },
    });
    renderComponent(<PhotoAnalysisScreen />);
    fireEvent.click(screen.getByLabelText("Edit Rice"));

    expect(
      screen.getAllByTestId("focus-field-label").map((l) => l.textContent),
    ).toEqual(expect.arrayContaining(["Food", "Quantity"]));
    // "Food name" keeps the visible label inside the accessible name.
    const name = screen.getByLabelText("Food name");
    const quantity = screen.getByLabelText("Quantity");
    fireEvent.change(name, { target: { value: "" } });
    fireEvent.focus(name);
    expect(name.getAttribute("placeholder")).toBe("e.g. grilled chicken");
    fireEvent.focus(quantity);
    expect(quantity.getAttribute("placeholder")).toBe("e.g. 1 cup or 200 g");
  });
});

describe("PhotoAnalysisScreen — Log button during a prep lookup", () => {
  it.each([true, false])("disabled only while pending: %s", (isPrepPending) => {
    const foods = [
      { name: "Rice", quantity: "1 cup", confidence: 0.9, nutrition: null },
    ];
    const handleLogSelected = vi.fn();
    mockUsePhotoAnalysis.mockReturnValue({
      isAnalyzing: false,
      isConfirming: false,
      isPrepPending,
      handleLogSelected,
      loadingText: "",
      analysisResult: { foods, overallConfidence: 0.9 },
      showNutrition: true,
      showLogButton: true,
      foods,
      selectedFoods: foods,
      selectedItems: new Set([0]),
      prepMethods: {},
      prepLoading: {},
      totals: { calories: 0, protein: 0, carbs: 0, fat: 0 },
      error: null,
      BeverageSheet: () => null,
      haptics: { impact: vi.fn(), notification: vi.fn(), selection: vi.fn() },
    });
    renderComponent(<PhotoAnalysisScreen />);

    const button = screen.getByLabelText("Log 1 items to today");
    expect(button.getAttribute("aria-disabled") === "true").toBe(isPrepPending);
    fireEvent.click(button);
    expect(handleLogSelected).toHaveBeenCalledTimes(isPrepPending ? 0 : 1);
  });
});

describe("PhotoAnalysisScreen — follow-up Return key", () => {
  it("Done on the multiline answer submits it", () => {
    const handleFollowUpAnswer = vi.fn();
    mockUsePhotoAnalysis.mockReturnValue({
      isAnalyzing: false,
      loadingText: "",
      analysisResult: {
        foods: [],
        overallConfidence: 0.5,
        followUpQuestions: ["How was it cooked?"],
      },
      showFollowUp: true,
      followUpIndex: 0,
      handleFollowUpAnswer,
      handleSkipFollowUp: vi.fn(),
      foods: [],
      selectedFoods: [],
      selectedItems: new Set(),
      prepMethods: {},
      prepLoading: {},
      totals: { calories: 0, protein: 0, carbs: 0, fat: 0 },
      error: null,
      BeverageSheet: () => null,
      haptics: { impact: vi.fn(), notification: vi.fn(), selection: vi.fn() },
    });
    renderComponent(<PhotoAnalysisScreen />);
    const input = screen.getByLabelText("Your answer to: How was it cooked?");
    fireEvent.change(input, { target: { value: "Grilled" } });
    const props = reactProps(input);
    // Without it a multiline field turns Return into a line break.
    expect(props.submitBehavior).toBe("blurAndSubmit");
    act(() => {
      (props.onSubmitEditing as () => void)();
    });
    expect(handleFollowUpAnswer).toHaveBeenCalledWith(
      "How was it cooked?",
      "Grilled",
    );
  });
});

// Accessibility audit 2026-11-21 M13: the assertive live region wrapped the
// Try again button, so TalkBack re-read the whole container (button included)
// on every change; only the message is the alert now.
describe("PhotoAnalysisScreen — analysis error", () => {
  it("makes only the message the alert, with Try again beside it", () => {
    mockUsePhotoAnalysis.mockReturnValue({
      isAnalyzing: false,
      loadingText: "",
      analysisResult: null,
      showFollowUp: false,
      followUpIndex: 0,
      handleFollowUpAnswer: vi.fn(),
      handleSkipFollowUp: vi.fn(),
      foods: [],
      selectedFoods: [],
      selectedItems: new Set(),
      prepMethods: {},
      prepLoading: {},
      totals: { calories: 0, protein: 0, carbs: 0, fat: 0 },
      error: "Couldn't analyze this photo.",
      BeverageSheet: () => null,
      haptics: { impact: vi.fn(), notification: vi.fn(), selection: vi.fn() },
    });
    renderComponent(<PhotoAnalysisScreen />);
    expect(screen.getByRole("alert").textContent).toBe(
      "Couldn't analyze this photo.",
    );
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
  });
});

// Accessibility audit 2026-11-21 M8: the follow-up sheet is an absolute
// overlay — on TalkBack the results list behind it stayed reachable, and the
// question appeared silently with an input that did not say what it asked.
describe("PhotoAnalysisScreen — follow-up question accessibility", () => {
  const withFollowUp = () =>
    mockUsePhotoAnalysis.mockReturnValue({
      isAnalyzing: false,
      loadingText: "",
      analysisResult: {
        foods: [],
        overallConfidence: 0.5,
        followUpQuestions: ["How was it cooked?"],
      },
      showFollowUp: true,
      followUpIndex: 0,
      handleFollowUpAnswer: vi.fn(),
      handleSkipFollowUp: vi.fn(),
      foods: [],
      selectedFoods: [],
      selectedItems: new Set(),
      prepMethods: {},
      prepLoading: {},
      totals: { calories: 0, protein: 0, carbs: 0, fat: 0 },
      error: null,
      BeverageSheet: () => null,
      haptics: { impact: vi.fn(), notification: vi.fn(), selection: vi.fn() },
    });

  it("announces the question and hides the results behind it", () => {
    const announce = vi.spyOn(AccessibilityInfo, "announceForAccessibility");
    announce.mockClear();
    withFollowUp();
    const { container } = renderComponent(<PhotoAnalysisScreen />);
    expect(announce).toHaveBeenCalledWith(
      "Quick question, 1 of 1: How was it cooked?",
    );
    const scroll = container.querySelector(
      "[data-testid='photo-analysis-scroll']",
    );
    expect(scroll?.getAttribute("aria-hidden")).toBe("true");
  });
});

// Accessibility audit 2026-11-06 H3 + M6: both screen states of this modal
// route keep VoiceOver inside it, and the photo is decorative (a bare RN
// Image ignores accessibilityLabel unless it is accessible).
describe("PhotoAnalysisScreen — modal containment and decorative photo", () => {
  const results = () => ({
    isAnalyzing: false,
    loadingText: "",
    analysisResult: { foods: [], overallConfidence: 0.9 },
    showNutrition: true,
    foods: [],
    selectedFoods: [],
    selectedItems: new Set(),
    prepMethods: {},
    prepLoading: {},
    totals: { calories: 0, protein: 0, carbs: 0, fat: 0 },
    error: null,
    BeverageSheet: () => null,
    haptics: { impact: vi.fn(), notification: vi.fn(), selection: vi.fn() },
  });

  it("the analyzing state is modal", () => {
    renderLoading();
    expect(
      screen
        .getByText("Analyzing your photo...")
        .closest('[aria-modal="true"]'),
    ).not.toBeNull();
  });

  it("the results state is modal and the photo is hidden from screen readers", () => {
    mockUsePhotoAnalysis.mockReturnValue(results());
    const { container } = renderComponent(<PhotoAnalysisScreen />);

    const img = container.querySelector("img");
    expect(img).not.toBeNull();
    expect(img!.closest('[aria-modal="true"]')).not.toBeNull();
    expect(screen.queryByLabelText("Photo being analyzed")).toBeNull();
  });
});
