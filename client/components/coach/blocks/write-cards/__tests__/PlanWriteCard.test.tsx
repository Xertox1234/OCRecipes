// @vitest-environment jsdom
import React, { useState } from "react";
import { screen, fireEvent } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderComponent } from "../../../../../../test/utils/render-component";
import WriteCard from "../WriteCard";
import { clearCardMemory } from "@/components/kit/card-memory";
import type {
  PlanCardPayload,
  PlanRecipeRef,
  WriteCardBlock,
  WriteCardEdits,
} from "@shared/schemas/coach-write-cards";
import { planDayLabel, planShoppingPreview } from "../write-card-utils";

vi.mock("@/lib/query-client", () => ({
  apiRequest: vi.fn(),
  resolveImageUrl: (url: string | null | undefined) => url ?? null,
}));
vi.mock("@/hooks/useHaptics", () => ({
  useHaptics: () => ({
    selection: vi.fn(),
    impact: vi.fn(),
    notification: vi.fn(),
  }),
}));

const ref = (id: number, title: string, calories = 500): PlanRecipeRef => ({
  source: "community",
  id,
  title,
  calories,
  protein: 40,
});
const payload = (over: Partial<PlanCardPayload> = {}): PlanCardPayload => ({
  rows: [
    {
      plannedDate: "2026-11-09",
      mealType: "dinner",
      recipe: ref(1, "Chicken shawarma bowl", 520),
      alternatives: [ref(11, "Turkey chili"), ref(12, "Tofu stir-fry")],
      alreadyPlanned: null,
    },
    {
      plannedDate: "2026-11-10",
      mealType: "dinner",
      recipe: ref(2, "Indian spiced lentil stew", 480),
      alternatives: [],
      alreadyPlanned: "Leftover curry",
    },
    {
      plannedDate: "2026-11-11",
      mealType: "dinner",
      recipe: ref(3, "Salmon with herb rice", 560),
      alternatives: [],
      alreadyPlanned: null,
    },
  ],
  shoppingListId: 7,
  ...over,
});
const blockOf = (p: PlanCardPayload): WriteCardBlock => ({
  type: "write_card",
  cardId: "6f1c2b9e-1a2b-4c3d-8e9f-0a1b2c3d4e5f",
  kind: "plan",
  status: "live",
  payload: p,
});

function Harness({ p = payload() }: { p?: PlanCardPayload }) {
  const [edits, setEdits] = useState<WriteCardEdits>({});
  return <WriteCard block={blockOf(p)} edits={edits} onEdit={setEdits} />;
}

describe("PlanWriteCard", () => {
  beforeEach(() => clearCardMemory());

  describe("with a shopping section (A1)", () => {
    const combined = () =>
      payload({
        shopping: {
          lists: [{ id: 7, title: "Weekly shop" }],
          defaultListId: 7,
          newListName: "Meal plan shopping",
          ingredients: {
            "community:1": ["Chicken", "Rice"],
            "community:12": ["Tofu", "Rice"],
            "community:2": ["Lentils"],
            "community:3": ["Salmon"],
          },
        },
      });
    const TICK = "Add the shopping for these meals";

    it("starts ticked, names what the meals need and offers the lists", () => {
      renderComponent(<Harness p={combined()} />);
      fireEvent.click(screen.getByRole("button", { name: /^Shopping, On/ }));
      expect(
        screen
          .getByRole("checkbox", { name: TICK })
          .getAttribute("aria-checked"),
      ).toBe("true");
      expect(screen.getByText("Chicken, Rice, Lentils, Salmon")).toBeDefined();
      expect(
        screen
          .getByRole("radio", { name: "Weekly shop" })
          .getAttribute("aria-checked"),
      ).toBe("true");
      expect(
        screen.getByRole("radio", { name: "New list (Meal plan shopping)" }),
      ).toBeDefined();
      // Audit L6: the shopping list choice is a named group.
      expect(
        screen.getByRole("radiogroup", { name: "Shopping list" }),
      ).toBeDefined();
      expect(
        screen.getByRole("button", { name: "Plan 3 dinners + shopping" }),
      ).toBeDefined();
      // The older tick is not shown as well.
      expect(
        screen.queryByRole("checkbox", {
          name: "Also add the shopping to my grocery list",
        }),
      ).toBeNull();
    });

    it("the preview follows a swap", () => {
      renderComponent(<Harness p={combined()} />);
      fireEvent.click(
        screen.getByRole("button", { name: /dinner, Chicken shawarma bowl/i }),
      );
      fireEvent.click(
        screen.getByRole("radio", { name: "Tofu stir-fry, 500 cal" }),
      );
      fireEvent.click(screen.getByRole("button", { name: /^Shopping, On/ }));
      expect(screen.getByText("Tofu, Rice, Lentils, Salmon")).toBeDefined();
    });
  });

  it("planShoppingPreview shortens a long list", () => {
    expect(planShoppingPreview(["a", "b", "c"], 2)).toBe("a, b and 1 more");
    expect(planShoppingPreview(["a", "b"], 2)).toBe("a, b");
  });

  it("planDayLabel names the day", () => {
    expect(planDayLabel("2026-11-09")).toMatch(/Mon/);
  });
});
