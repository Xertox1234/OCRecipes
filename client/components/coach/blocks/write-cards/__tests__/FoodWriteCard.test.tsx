// @vitest-environment jsdom
import React, { useState } from "react";
import { screen, fireEvent, act } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderComponent } from "../../../../../../test/utils/render-component";
import WriteCard from "../WriteCard";
import { resetWriteCardSessions } from "../write-card-session";
import { clearCardMemory } from "@/components/kit/card-memory";
import type {
  WriteCardBlock,
  WriteCardEdits,
} from "@shared/schemas/coach-write-cards";

const { mockApiRequest } = vi.hoisted(() => ({ mockApiRequest: vi.fn() }));
vi.mock("@/lib/query-client", () => ({
  apiRequest: (...args: unknown[]) => mockApiRequest(...args),
}));
vi.mock("@/hooks/useHaptics", () => ({
  useHaptics: () => ({
    selection: vi.fn(),
    impact: vi.fn(),
    notification: vi.fn(),
  }),
}));

const CARD_ID = "6f1c2b9e-1a2b-4c3d-8e9f-0a1b2c3d4e5f";

const block = (overrides: Partial<WriteCardBlock> = {}): WriteCardBlock => ({
  type: "write_card",
  cardId: CARD_ID,
  kind: "food",
  status: "live",
  payload: {
    items: [
      {
        name: "Large eggs",
        unitLabel: "egg",
        perUnit: { calories: 72, protein: 6, carbs: 0, fat: 5 },
        count: 2,
        source: "lookup",
      },
      {
        name: "Whole-wheat toast",
        unitLabel: "slice",
        perUnit: { calories: 82, protein: 4, carbs: 14, fat: 1 },
        count: 1,
        source: "estimate",
      },
    ],
    mealType: "breakfast",
    day: "today",
  },
  ...overrides,
});

/** The chat owns the edits; this harness plays that part. */
function Harness({
  initial,
  replyInFlight,
}: {
  initial: WriteCardBlock;
  replyInFlight?: boolean;
}) {
  const [edits, setEdits] = useState<WriteCardEdits>({});
  return (
    <WriteCard
      block={initial}
      edits={edits}
      onEdit={setEdits}
      replyInFlight={replyInFlight}
    />
  );
}

/** One part of the card, opened by its heading. */
const open = (part: RegExp) => {
  fireEvent.click(screen.getByRole("button", { name: /^2 Large eggs/ }));
  fireEvent.click(screen.getByRole("button", { name: part }));
};
const ok = (body: unknown) => ({ json: async () => body });

/** A save shows its tick, then green, then the line: over a second. */
const FOLDED = { timeout: 5000 };

describe("FoodWriteCard", () => {
  beforeEach(() => {
    mockApiRequest.mockReset();
    clearCardMemory();
    resetWriteCardSessions();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("adds up again after + on eggs", () => {
    renderComponent(<Harness initial={block()} />);
    expect(screen.getByRole("button", { name: /226 calories$/ })).toBeDefined();
    open(/^Foods/);
    fireEvent.click(screen.getByLabelText("More Large eggs"));
    expect(screen.getByRole("button", { name: /298 calories$/ })).toBeDefined();
  });

  it("tapping save calls save with counts only", async () => {
    mockApiRequest.mockResolvedValue(
      ok({ status: "saved", receipt: "✓ Logged to Breakfast · 298 cal" }),
    );
    renderComponent(<Harness initial={block()} />);
    open(/^Foods/);
    fireEvent.click(screen.getByLabelText("More Large eggs"));
    fireEvent.click(screen.getByRole("button", { name: /298 calories$/ }));
    expect(
      await screen.findByText("Logged to Breakfast · 298 cal", {}, FOLDED),
    ).toBeDefined();
    expect(mockApiRequest).toHaveBeenCalledWith(
      "POST",
      `/api/coach/cards/${CARD_ID}/save`,
      { edits: { counts: [3, 1] } },
      expect.objectContaining({
        headers: expect.objectContaining({ "X-Timezone": expect.any(String) }),
      }),
    );
  });

  // WCAG 2.2.1 (owner decision 2026-11-22): no timer. Undo stays until the
  // user sends the next message or leaves the screen.
  it("saved shows Undo, and it does not time out", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    mockApiRequest.mockResolvedValue(
      ok({ status: "saved", receipt: "✓ Logged to Breakfast · 226 cal" }),
    );
    renderComponent(<Harness initial={block()} />);
    fireEvent.click(screen.getByRole("button", { name: /226 calories$/ }));
    expect(
      await screen.findByRole("button", { name: /^Undo/ }, FOLDED),
    ).toBeDefined();
    await act(async () => {
      vi.advanceTimersByTime(10 * 60 * 1000);
    });
    expect(screen.getByRole("button", { name: /^Undo/ })).toBeDefined();
  });

  it("Undo goes when the user sends the next message", async () => {
    mockApiRequest.mockResolvedValue(
      ok({ status: "saved", receipt: "✓ Logged to Breakfast · 226 cal" }),
    );
    const { rerender } = renderComponent(<Harness initial={block()} />);
    fireEvent.click(screen.getByRole("button", { name: /226 calories$/ }));
    await screen.findByRole("button", { name: /^Undo/ }, FOLDED);

    rerender(<Harness initial={block()} replyInFlight />);
    expect(screen.queryByRole("button", { name: /^Undo/ })).toBeNull();
    expect(screen.getByText("Logged to Breakfast · 226 cal")).toBeDefined();

    // The reply finishing does not bring it back.
    rerender(<Harness initial={block()} replyInFlight={false} />);
    expect(screen.queryByRole("button", { name: /^Undo/ })).toBeNull();
  });

  it("Undo asks the server to take it back, and offers it again", async () => {
    mockApiRequest
      .mockResolvedValueOnce(
        ok({ status: "saved", receipt: "✓ Logged to Breakfast · 226 cal" }),
      )
      .mockResolvedValueOnce(ok({ status: "live" }));
    renderComponent(<Harness initial={block()} />);
    fireEvent.click(screen.getByRole("button", { name: /226 calories$/ }));
    fireEvent.click(
      await screen.findByRole("button", { name: /^Undo/ }, FOLDED),
    );
    expect(
      await screen.findByRole("button", { name: /^Add again/ }),
    ).toBeDefined();
    expect(mockApiRequest).toHaveBeenLastCalledWith(
      "POST",
      `/api/coach/cards/${CARD_ID}/undo`,
      undefined,
      { headers: { "X-Timezone": expect.any(String) } },
    );
  });

  it("replaced card has no enabled buttons", () => {
    renderComponent(<Harness initial={block({ status: "replaced" })} />);
    expect(screen.getByText("Replaced by a newer card")).toBeDefined();
    for (const b of screen.queryAllByRole("button")) {
      expect(b.getAttribute("aria-disabled")).toBe("true");
    }
    expect(screen.queryByRole("button", { name: /226 calories$/ })).toBeNull();
  });

  it("a card saved earlier shows its receipt without Undo", () => {
    renderComponent(
      <Harness
        initial={block({
          status: "saved",
          receipt: "✓ Logged to Lunch · 298 cal",
        })}
      />,
    );
    expect(screen.getByText("Logged to Lunch · 298 cal")).toBeDefined();
    expect(screen.queryByRole("button", { name: /^Undo/ })).toBeNull();
  });

  it("meal and day chips are radios and change the edits", () => {
    renderComponent(<Harness initial={block()} />);
    open(/^Meal/);
    const lunch = screen.getByRole("radio", { name: "Lunch" });
    fireEvent.click(lunch);
    expect(lunch.getAttribute("aria-checked")).toBe("true");
    expect(
      screen
        .getByRole("radio", { name: "Yesterday" })
        .getAttribute("aria-checked"),
    ).toBe("false");
  });

  // Audit 2026-11-24 L6: the groups had no name, so TalkBack read "Lunch,
  // radio button" with no sign it was the meal. iOS Fabric drops a group's
  // label (accepted, docs/rules/accessibility.md); Android reads it.
  it("names the day and meal radio groups", () => {
    renderComponent(<Harness initial={block()} />);
    open(/^Meal/);
    expect(screen.getByRole("radiogroup", { name: "Day" })).toBeDefined();
    expect(screen.getByRole("radiogroup", { name: "Meal" })).toBeDefined();
  });
});
