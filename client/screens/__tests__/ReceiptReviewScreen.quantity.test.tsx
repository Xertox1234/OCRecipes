// @vitest-environment jsdom
import React from "react";
import { screen, fireEvent } from "@testing-library/react";
import { renderComponent } from "../../../test/utils/render-component";
import ReceiptReviewScreen from "../ReceiptReviewScreen";

const { mockTriggerPop, mockNotification, confirmSpy } = vi.hoisted(() => ({
  mockTriggerPop: vi.fn(),
  mockNotification: vi.fn(),
  confirmSpy: vi.fn(),
}));

// The same object every time: the page takes each result over once.
const mockScan = vi.hoisted(() => ({
  state: "ready",
  result: {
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
  },
  busy: false,
  retry: vi.fn(),
  stop: vi.fn(),
}));

vi.mock("@/context/ToastContext", () => ({
  useToast: () => ({ error: vi.fn(), success: vi.fn(), info: vi.fn() }),
}));

vi.mock("@react-navigation/native", () => ({
  useNavigation: () => ({
    navigate: vi.fn(),
    replace: vi.fn(),
    popToTop: vi.fn(),
    goBack: vi.fn(),
    isFocused: () => true,
  }),
  useRoute: () => ({ params: { photoUris: ["file://r.jpg"] } }),
}));

vi.mock("@react-navigation/elements", () => ({
  useHeaderHeight: () => 44,
}));

vi.mock("@/hooks/useHaptics", () => ({
  useHaptics: () => ({
    impact: vi.fn(),
    selection: vi.fn(),
    notification: mockNotification,
  }),
}));

// The pop fires its own Success haptic, so the trigger spy stands for both.
vi.mock("@/hooks/useSuccessAnimation", () => ({
  useSuccessPop: () => ({ trigger: mockTriggerPop, animatedStyle: {} }),
}));

vi.mock("@/components/SwipeableRow", () => ({
  SwipeableRow: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
}));

vi.mock("@/hooks/useReceiptScan", () => ({
  useReceiptScan: () => mockScan,
  useReceiptConfirm: () => ({
    mutate: (
      items: unknown,
      opts: { onSuccess?: (r: { added: number }) => void },
    ) => {
      confirmSpy(items);
      opts.onSuccess?.({ added: 1 });
    },
    isPending: false,
  }),
}));

beforeEach(() => {
  vi.clearAllMocks();
});

const qty = async () =>
  (await screen.findByLabelText("Quantity for Milk, each")) as HTMLInputElement;

describe("ReceiptReviewScreen — quantity box", () => {
  // Spec §5.4: the unit is always visible right after the box, and — with no
  // floating label — named in the box's accessible name.
  it("shows the unit right after the box and names it in the box's label", async () => {
    renderComponent(<ReceiptReviewScreen />);
    const input = await qty();
    const unit = screen.getByTestId("receipt-qty-unit-Milk");
    expect(unit.textContent).toBe("each");
    // Right after the box: the next sibling of the field the input sits in.
    expect(input.parentElement?.nextElementSibling).toBe(unit);
    // The box's label already says it; the text is not read a second time.
    expect(unit.getAttribute("aria-hidden")).toBe("true");
  });

  it("keeps '1.' while typing, commits 1.5, and may be emptied until blur", async () => {
    renderComponent(<ReceiptReviewScreen />);
    const input = await qty();

    fireEvent.change(input, { target: { value: "1." } });
    expect((await qty()).value).toBe("1.");

    fireEvent.change(await qty(), { target: { value: "1.5" } });
    expect((await qty()).value).toBe("1.5");

    fireEvent.change(await qty(), { target: { value: "" } });
    expect((await qty()).value).toBe("");

    fireEvent.blur(await qty());
    expect((await qty()).value).toBe("1.5");
  });

  it("accepts a comma decimal and sends the number on confirm", async () => {
    renderComponent(<ReceiptReviewScreen />);
    fireEvent.change(await qty(), { target: { value: "2,5" } });
    fireEvent.click(await screen.findByLabelText("Add 1 items to pantry"));
    expect(confirmSpy).toHaveBeenCalledWith([
      expect.objectContaining({ name: "Milk", quantity: 2.5 }),
    ]);
  });

  it("restores the last good quantity on blur after junk input", async () => {
    renderComponent(<ReceiptReviewScreen />);
    fireEvent.change(await qty(), { target: { value: "abc" } });
    fireEvent.blur(await qty());
    expect((await qty()).value).toBe("1");
  });
});
