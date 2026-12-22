// @vitest-environment jsdom
import React from "react";
import { fireEvent, screen } from "@testing-library/react";
import * as Haptics from "expo-haptics";
import type { LayoutChangeEvent } from "react-native";
import { renderComponent } from "../../../../test/utils/render-component";
import { Spacing } from "@/constants/theme";
import AllergiesScreen from "../AllergiesScreen";

// The severity question used to open below the whole allergen list, off
// screen on a phone, so a tap on an allergen looked like it did nothing.
// It now opens directly under the allergen that was tapped.

const { mockNextStep, mockPrevStep } = vi.hoisted(() => ({
  mockNextStep: vi.fn(),
  mockPrevStep: vi.fn(),
}));

vi.mock("@/context/OnboardingContext", () => ({
  useOnboarding: () => ({
    data: { allergies: [], healthConditions: [] },
    updateData: vi.fn(),
    nextStep: mockNextStep,
    prevStep: mockPrevStep,
    currentStep: 4,
  }),
}));

// jsdom never lays out, so each tile reports a row top of its own on mount.
const ROW_TOP: Record<string, number> = { Peanuts: 0, Eggs: 300 };
vi.mock("@/components/SelectableTile", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/components/SelectableTile")>();
  return {
    SelectableTile: (
      props: React.ComponentProps<typeof actual.SelectableTile>,
    ) => {
      const { onLayout, accessibilityLabel } = props;
      React.useEffect(() => {
        const y = ROW_TOP[accessibilityLabel];
        if (y === undefined) return;
        onLayout?.({ nativeEvent: { layout: { y } } } as LayoutChangeEvent);
      }, [onLayout, accessibilityLabel]);
      return <actual.SelectableTile {...props} />;
    },
  };
});

const scrollTo = vi.fn();

beforeEach(() => {
  // jsdom has no scrollTo, and the ScrollView mock is a plain div.
  HTMLElement.prototype.scrollTo = scrollTo;
  vi.clearAllMocks();
});

// The footer read "No Allergies" with a question open, and moved on without
// the allergy.
describe("AllergiesScreen — moving on with a severity still to choose", () => {
  const message = "Choose a severity for Eggs, or tap Eggs again to cancel.";

  it("stays on the step and says which allergy needs a severity", () => {
    renderComponent(<AllergiesScreen />);
    fireEvent.click(screen.getByRole("checkbox", { name: "Eggs" }));
    expect(screen.queryByText("No Allergies")).toBeNull();

    fireEvent.click(screen.getByText("Continue"));

    expect(mockNextStep).not.toHaveBeenCalled();
    expect(screen.getByText(message)).toBeTruthy();
  });

  it("buzzes the error and scrolls to that allergen's row", () => {
    renderComponent(<AllergiesScreen />);
    fireEvent.click(screen.getByRole("checkbox", { name: "Eggs" }));
    fireEvent.click(screen.getByText("Continue"));

    expect(Haptics.notificationAsync).toHaveBeenCalledExactlyOnceWith(
      Haptics.NotificationFeedbackType.Error,
    );
    expect(scrollTo).toHaveBeenCalledExactlyOnceWith({
      y: 300 - Spacing.md,
      animated: true,
    });
  });

  it("a second tap cancels the allergy and lets the step move on", () => {
    renderComponent(<AllergiesScreen />);
    const eggs = screen.getByRole("checkbox", { name: "Eggs" });
    fireEvent.click(eggs);
    fireEvent.click(screen.getByText("Continue"));

    fireEvent.click(eggs);
    expect(screen.queryByText(message)).toBeNull();
    fireEvent.click(screen.getByText("No Allergies"));
    expect(mockNextStep).toHaveBeenCalledTimes(1);
  });

  it("never blocks going back", () => {
    renderComponent(<AllergiesScreen />);
    fireEvent.click(screen.getByRole("checkbox", { name: "Eggs" }));
    fireEvent.click(screen.getByLabelText("Go back"));
    expect(mockPrevStep).toHaveBeenCalledTimes(1);
  });
});

describe("AllergiesScreen — severity question", () => {
  it("opens directly under the tapped allergen, before the next one", () => {
    renderComponent(<AllergiesScreen />);
    fireEvent.click(screen.getByRole("checkbox", { name: "Dairy/Milk" }));

    const question = screen.getByText(/How severe is your Dairy\/Milk allergy/);
    const tapped = screen.getByRole("checkbox", { name: "Dairy/Milk" });
    const next = screen.getByRole("checkbox", { name: "Eggs" });

    // DOCUMENT_POSITION_FOLLOWING (4): the argument comes after the node.
    expect(tapped.compareDocumentPosition(question) & 4).toBe(4);
    expect(question.compareDocumentPosition(next) & 4).toBe(4);
  });

  it("closes when the same allergen is tapped again", () => {
    renderComponent(<AllergiesScreen />);
    const eggs = screen.getByRole("checkbox", { name: "Eggs" });
    fireEvent.click(eggs);
    expect(screen.getByText(/How severe is your Eggs allergy/)).toBeTruthy();

    fireEvent.click(eggs);
    expect(screen.queryByText(/How severe is your Eggs allergy/)).toBeNull();
  });
});
