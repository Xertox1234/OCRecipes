// @vitest-environment jsdom
import React from "react";
import { fireEvent, screen } from "@testing-library/react";
import { renderComponent } from "../../../../test/utils/render-component";
import AllergiesScreen from "../AllergiesScreen";

// The severity question used to open below the whole allergen list, off
// screen on a phone, so a tap on an allergen looked like it did nothing.
// It now opens directly under the allergen that was tapped.

vi.mock("@/context/OnboardingContext", () => ({
  useOnboarding: () => ({
    data: { allergies: [], healthConditions: [] },
    updateData: vi.fn(),
    nextStep: vi.fn(),
    prevStep: vi.fn(),
    currentStep: 4,
  }),
}));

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
