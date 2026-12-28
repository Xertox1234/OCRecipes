// @vitest-environment jsdom
import React from "react";
import { act, fireEvent, screen } from "@testing-library/react";
import { AccessibilityInfo } from "react-native";
import { renderComponent } from "../../../test/utils/render-component";
import ReceiptReviewScreen from "../ReceiptReviewScreen";
import { LOADING_ANNOUNCEMENT_DELAY_MS } from "@/hooks/useDelayedLoadingAnnouncement";

// Accessibility audit 2026-11-06 H1/M1: every state of this modal route keeps
// VoiceOver inside it, and the scan's loading / failure / AI-update
// transitions are spoken.

const { mockScan, mockToastError, mockGoBack, mockIsFocused } = vi.hoisted(
  () => ({
    mockIsFocused: vi.fn(() => true),
    mockToastError: vi.fn(),
    mockGoBack: vi.fn(),
    mockScan: {
      state: "reading" as "waiting" | "reading" | "ready" | "failed",
      result: null as unknown,
      busy: false,
      retry: vi.fn(),
      ocrTexts: undefined as string[] | undefined,
    },
  }),
);

vi.mock("@/context/ToastContext", () => ({
  useToast: () => ({ error: mockToastError, success: vi.fn(), info: vi.fn() }),
}));

vi.mock("@react-navigation/native", () => ({
  useNavigation: () => ({
    navigate: vi.fn(),
    replace: vi.fn(),
    popToTop: vi.fn(),
    goBack: mockGoBack,
    isFocused: mockIsFocused,
  }),
  useRoute: () => ({
    params: { photoUris: ["file://r.jpg"], ocrTexts: mockScan.ocrTexts },
  }),
}));

vi.mock("@react-navigation/elements", () => ({
  useHeaderHeight: () => 44,
}));

vi.mock("@/hooks/useHaptics", () => ({
  useHaptics: () => ({
    impact: vi.fn(),
    selection: vi.fn(),
    notification: vi.fn(),
  }),
}));

vi.mock("@/hooks/useSuccessAnimation", () => ({
  useSuccessPop: () => ({ trigger: vi.fn(), animatedStyle: {} }),
}));

vi.mock("@/components/SwipeableRow", () => ({
  SwipeableRow: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
}));

vi.mock("@/hooks/useReceiptScan", () => ({
  useReceiptScan: () => ({
    state: mockScan.state,
    result: mockScan.result,
    busy: mockScan.busy,
    retry: mockScan.retry,
    stop: vi.fn(),
  }),
  useReceiptConfirm: () => ({ mutate: vi.fn(), isPending: false }),
}));

const FOUR_ITEM_RECEIPT = [
  "CORNER SHOP\nBREAD 2.49\nEGGS 3.99\nAPPLES 1.25\nCHEESE 4.50\nTOTAL 12.23",
];

const aiMilk = {
  items: [
    {
      name: "Milk",
      quantity: 1,
      unit: "each",
      category: "dairy",
      isFood: true,
      estimatedShelfLifeDays: 7,
      confidence: 0.9,
    },
  ],
  isPartialExtraction: false,
  overallConfidence: 0.9,
};

/** The nearest `aria-modal` ancestor of the given text, or null. */
function modalRootOf(text: string): Element | null {
  return screen.getByText(text).closest('[aria-modal="true"]');
}

let announce: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  mockScan.busy = false;
  mockScan.retry.mockClear();
  mockToastError.mockClear();
  mockGoBack.mockClear();
  mockScan.state = "reading";
  mockScan.result = null;
  mockScan.ocrTexts = undefined;
  announce = vi.spyOn(AccessibilityInfo, "announceForAccessibility");
});

afterEach(() => {
  announce.mockRestore();
  vi.useRealTimers();
});

describe("ReceiptReviewScreen — item fields", () => {
  it("a name reads as words until it is edited; the quantity has an edge", () => {
    mockScan.state = "ready";
    mockScan.result = aiMilk;
    renderComponent(<ReceiptReviewScreen />);
    const outlineBy = (label: RegExp) =>
      screen
        .getByLabelText(label)
        .parentElement?.querySelector('[data-testid="focus-field-outline"]');
    expect(outlineBy(/^Item name: Milk/)).toBeNull();
    expect(outlineBy(/^Quantity for Milk/)).not.toBeNull();
  });
});

/** The page while it reads, and then what came of it. */
function readThen(end: { state: "ready" | "failed"; result?: unknown }) {
  const page = renderComponent(<ReceiptReviewScreen />);
  mockScan.state = end.state;
  mockScan.result = end.result ?? null;
  page.rerender(<ReceiptReviewScreen />);
}

// The title bar is see-through, so the page itself starts under it.
it("the list starts below the title bar", () => {
  mockScan.state = "ready";
  mockScan.result = aiMilk;
  renderComponent(<ReceiptReviewScreen />);
  const page = screen
    .getByLabelText("Item name: Milk")
    .closest<HTMLElement>('[aria-modal="true"]');
  expect(page?.style.paddingTop).toBe("44px");
});

describe("ReceiptReviewScreen — accessibility", () => {
  it("the loading state is modal and announces loading", () => {
    vi.useFakeTimers();
    renderComponent(<ReceiptReviewScreen />);

    expect(modalRootOf("Analyzing receipt...")).not.toBeNull();
    act(() => {
      vi.advanceTimersByTime(LOADING_ANNOUNCEMENT_DELAY_MS);
    });
    expect(announce).toHaveBeenCalledWith("Loading");
  });

  it("one that waits for another says so, in words and aloud", () => {
    vi.useFakeTimers();
    mockScan.state = "waiting";
    renderComponent(<ReceiptReviewScreen />);

    expect(modalRootOf("Your last receipt is still being read")).not.toBeNull();
    act(() => {
      vi.advanceTimersByTime(LOADING_ANNOUNCEMENT_DELAY_MS);
    });
    expect(announce).toHaveBeenCalledExactlyOnceWith(
      "Your last receipt is still being read. This one is next.",
    );
  });

  it("the failed-scan state is modal and the failure is spoken at once", () => {
    readThen({ state: "failed" });

    expect(modalRootOf("Could not read the receipt")).not.toBeNull();
    expect(announce).toHaveBeenCalledWith(
      expect.stringContaining("Could not read the receipt"),
    );
    expect(mockToastError).not.toHaveBeenCalled();
  });

  // VoiceOver moves to the new page first and would talk over it.
  it("a failure opened from its pill is spoken after the page has opened", () => {
    vi.useFakeTimers();
    mockScan.state = "failed";
    renderComponent(<ReceiptReviewScreen />);
    expect(announce).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(LOADING_ANNOUNCEMENT_DELAY_MS);
    });
    expect(announce).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining("Could not read the receipt"),
    );
  });

  it("Try again reads the same pictures; Go back leaves", () => {
    mockScan.state = "failed";
    renderComponent(<ReceiptReviewScreen />);
    fireEvent.click(screen.getByLabelText("Try again"));
    expect(mockScan.retry).toHaveBeenCalledOnce();
    expect(mockGoBack).not.toHaveBeenCalled();
    fireEvent.click(screen.getByLabelText("Go back"));
    expect(mockGoBack).toHaveBeenCalledOnce();
  });

  it("blames the other receipt, not the photo, when the server is busy", () => {
    mockScan.state = "failed";
    mockScan.busy = true;
    renderComponent(<ReceiptReviewScreen />);
    expect(screen.queryByText("Could not read the receipt")).toBeNull();
    expect(
      screen.getByText("Your last receipt is still being read"),
    ).toBeTruthy();
  });

  it("a failed AI scan behind the quick list is a message, not a failure page", () => {
    mockScan.ocrTexts = FOUR_ITEM_RECEIPT;
    readThen({ state: "failed" });

    expect(announce).not.toHaveBeenCalledWith(
      expect.stringContaining("Could not read the receipt"),
    );
    expect(mockToastError).toHaveBeenCalledExactlyOnceWith(
      "Couldn't finish reading your receipt. Check the list before you add it.",
    );
    expect(screen.getByLabelText("Item name: BREAD")).toBeTruthy();
  });

  it.each([undefined, FOUR_ITEM_RECEIPT])(
    "under another page, a failure is left to the pill",
    (ocrTexts) => {
      mockIsFocused.mockReturnValue(false);
      mockScan.ocrTexts = ocrTexts;
      readThen({ state: "failed" });
      mockIsFocused.mockReturnValue(true);
      expect(announce).not.toHaveBeenCalled();
      expect(mockToastError).not.toHaveBeenCalled();
    },
  );

  it("the no-items state is modal", () => {
    mockScan.state = "ready";
    mockScan.result = { ...aiMilk, items: [] };
    renderComponent(<ReceiptReviewScreen />);

    expect(modalRootOf("No food items found")).not.toBeNull();
  });

  it("an AI result replacing the OCR preview is announced on iOS", () => {
    mockScan.ocrTexts = FOUR_ITEM_RECEIPT;
    readThen({ state: "ready", result: aiMilk });

    expect(screen.getByText("Updated with AI analysis")).toBeTruthy();
    expect(announce).toHaveBeenCalledWith("Updated with AI analysis");
  });
});
