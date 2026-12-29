// @vitest-environment jsdom
// Coach v2 Phase 4: the save card in the new home. Every kind shares these
// states; food, which slides, stands for all of them. SaveCardFrame.test.tsx
// has the kinds with a button.
import React, { useState } from "react";
import { act, fireEvent, screen } from "@testing-library/react";
import { onlineManager } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderComponent } from "../../../../../../test/utils/render-component";
import { ApiError } from "@/lib/api-error";
import WriteCard from "../WriteCard";
import { resetWriteCardSessions } from "../write-card-session";
import { clearCardMemory } from "@/components/kit/card-memory";
import { reactProps } from "../../../../../../test/utils/react-props";
import type {
  PlanCardPayload,
  WriteCardBlock,
  WriteCardEdits,
} from "@shared/schemas/coach-write-cards";

const { api, chat, focused, invalidate } = vi.hoisted(() => ({
  /** Whether reading the chat again works. */
  chat: { read: true, heard: new Set<(event: unknown) => void>() },
  api: vi.fn(),
  focused: [] as string[],
  invalidate: vi.fn(() => Promise.resolve()),
}));
vi.mock("@/lib/query-client", () => ({
  apiRequest: (...args: unknown[]) => api(...args),
  resolveImageUrl: (url: string | null | undefined) => url ?? null,
}));
vi.mock("@tanstack/react-query", async (original) => ({
  ...(await original<typeof import("@tanstack/react-query")>()),
  useQueryClient: () => ({
    invalidateQueries: invalidate,
    // No timeline cached: a save refetches all of it.
    getQueryData: () => undefined,
    getQueryState: () => ({ isInvalidated: !chat.read }),
    getQueryCache: () => ({
      subscribe: (hear: (event: unknown) => void) => {
        chat.heard.add(hear);
        return () => chat.heard.delete(hear);
      },
    }),
  }),
}));
vi.mock("@/lib/a11y-focus", () => ({
  focusForScreenReader: (ref: { current: HTMLElement | null }) => {
    focused.push(
      ref.current?.getAttribute("aria-label") ??
        ref.current?.textContent ??
        "nothing",
    );
  },
}));
vi.mock("@/hooks/useHaptics", () => ({
  useHaptics: () => ({
    selection: vi.fn(),
    impact: vi.fn(),
    notification: vi.fn(),
  }),
}));

const RECEIPT = "✓ Logged to Breakfast · 72 cal";
const LINE = "Logged to Breakfast · 72 cal";
const FOOD = "1 Large eggs";
const LOG = "Log 1 Large eggs, 72 calories";
const card = (over: Partial<WriteCardBlock> = {}): WriteCardBlock => ({
  type: "write_card",
  cardId: "7a2c3b9e-1a2b-4c3d-8e9f-0a1b2c3d4e5f",
  kind: "food",
  status: "live",
  payload: {
    items: [
      {
        name: "Large eggs",
        unitLabel: "egg",
        perUnit: { calories: 72, protein: 6, carbs: 0, fat: 5 },
        count: 1,
        source: "lookup",
      },
    ],
    mealType: "breakfast",
    day: "today",
  },
  ...over,
});

type Ask = { onPress: () => void; disabled: boolean };
function Home({ block, askAgain }: { block: WriteCardBlock; askAgain?: Ask }) {
  const [edits, setEdits] = useState<WriteCardEdits>({});
  return (
    <WriteCard
      block={block}
      edits={edits}
      onEdit={setEdits}
      home
      askAgain={askAgain}
    />
  );
}

const ok = (body: unknown) => ({ json: () => Promise.resolve(body) });
const press = (name: string | RegExp) =>
  act(async () => void fireEvent.click(screen.getByRole("button", { name })));
/** The whole chat was read again, whether or not it says anything new. */
const chatRead = () =>
  act(async () =>
    [...chat.heard].forEach((hear) =>
      hear({
        type: "updated",
        action: { type: "success" },
        query: { queryKey: ["/api/chat/timeline"], state: {} },
      }),
    ),
  );
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
/**
 * Past the tick on the handle, the green line, and the fade after it. In
 * steps: each one starts its own timer only once the one before was drawn.
 */
const fold = async () => {
  for (let i = 0; i < 6; i++) await wait(500);
};
/** One more or fewer on a slider, as a screen reader does it. */
const step = (name: string, actionName: "increment" | "decrement") =>
  act(() =>
    (
      reactProps(screen.getByLabelText(name)).onAccessibilityAction as (
        e: object,
      ) => void
    )({ nativeEvent: { actionName } }),
  );

async function save() {
  api.mockResolvedValueOnce(ok({ status: "saved", receipt: RECEIPT }));
  await press(LOG);
}

describe("a save card in the new home", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    api.mockReset();
    invalidate.mockClear();
    chat.read = true;
    chat.heard.clear();
    focused.length = 0;
    resetWriteCardSessions();
    clearCardMemory();
    return () => vi.useRealTimers();
  });

  it("is headed by what it is for, and that it is not saved yet", async () => {
    renderComponent(<Home block={card()} />);
    expect(
      screen.getByRole("button", {
        name: "1 Large eggs, 72 cal · Breakfast · Today",
      }),
    ).toBeTruthy();
    expect(screen.getByText("Not saved yet")).toBeTruthy();
    // With no answer it may have been saved, so the card stops saying it.
    api.mockRejectedValueOnce(new TypeError("Network request failed"));
    await press(LOG);
    expect(screen.getByText(/^Can't tell if that saved/)).toBeTruthy();
    expect(screen.queryByText("Not saved yet")).toBeNull();
    // Nor while it tries again.
    api.mockReturnValueOnce(new Promise(() => {}));
    await press(/^Try again/);
    expect(screen.queryByText(/^Can't tell/)).toBeNull();
    expect(screen.queryByText("Not saved yet")).toBeNull();
  });

  it("says what an allergy card adds once, as its heading", () => {
    renderComponent(
      <Home block={card({ kind: "allergy", payload: { allergen: "milk" } })} />,
    );
    expect(screen.getAllByText("Add milk to your allergies")).toHaveLength(1);
  });

  it("holds its tick, then folds and shows green on the line, then Undo", async () => {
    renderComponent(<Home block={card()} />);
    await save();
    // On the handle: the card is still there, and sliding back undoes.
    expect(screen.getByText("Slide back to undo")).toBeTruthy();
    expect(screen.getByText(FOOD)).toBeTruthy();
    expect(screen.queryByText("Logged")).toBeNull();
    await wait(600);
    expect(screen.getByText("Logged")).toBeTruthy();
    expect(screen.queryByText(FOOD)).toBeNull();
    expect(screen.queryByText("Undo")).toBeNull();
    await wait(1000);
    expect(screen.queryByText("Logged")).toBeNull();
    expect(screen.getByText(LINE)).toBeTruthy();
    expect(screen.getByRole("button", { name: /^Undo/ })).toBeTruthy();
    // The slide is gone, so the screen reader goes to what it did, once the
    // line has come in: TalkBack ignores one still fading.
    expect(focused).toEqual([]);
    await fold();
    expect(focused).toEqual([LINE]);
  });

  it("saves once, however often it is pressed", async () => {
    renderComponent(<Home block={card()} />);
    api.mockReturnValueOnce(new Promise(() => {}));
    await press(LOG);
    expect(screen.getByText("Saving…")).toBeTruthy();
    await press(LOG);
    expect(api).toHaveBeenCalledTimes(1);
  });

  it("takes it back from the tick, with no green", async () => {
    renderComponent(<Home block={card()} />);
    await save();
    let answer: (body: unknown) => void = () => {};
    api.mockReturnValueOnce(new Promise((r) => (answer = r)));
    await press("Logged. Undo");
    // Still the card while it asks, however long that takes.
    await fold();
    expect(screen.getByText(FOOD)).toBeTruthy();
    expect(screen.queryByText("Logged")).toBeNull();
    await act(async () => answer(ok({ status: "live" })));
    await fold();
    expect(screen.getByText("Taken out of your food log")).toBeTruthy();
    expect(focused).toEqual(["Taken out of your food log"]);
  });

  it("says so on the line when taking it back failed", async () => {
    renderComponent(<Home block={card()} />);
    await save();
    api.mockRejectedValueOnce(new ApiError("500: x", undefined, 500));
    await press("Logged. Undo");
    await wait(1);
    expect(screen.queryByText("Logged")).toBeNull();
    expect(screen.getByText(LINE)).toBeTruthy();
    expect(screen.getByText("That wasn't undone. Try again.")).toBeTruthy();
  });

  it("names its row on every button, since older cards show the same ones", async () => {
    const ask = { onPress: vi.fn(), disabled: false };
    const view = renderComponent(
      <Home block={card({ status: "expired" })} askAgain={ask} />,
    );
    expect(
      screen.getByRole("button", { name: "Ask again: Large eggs · Breakfast" }),
    ).toBeTruthy();
    view.unmount();
    renderComponent(<Home block={card()} />);
    await save();
    await fold();
    api.mockResolvedValueOnce(ok({ status: "live" }));
    await press(`Undo: ${LINE}`);
    expect(
      screen.getByRole("button", { name: "Add again: Large eggs · Breakfast" }),
    ).toBeTruthy();
  });

  it("does not flash a card that arrives saved", async () => {
    renderComponent(
      <Home block={card({ status: "saved", receipt: RECEIPT })} />,
    );
    expect(screen.queryByText("Logged")).toBeNull();
    expect(screen.getByText(LINE)).toBeTruthy();
    await fold();
    expect(focused).toEqual([]);
  });

  it("offers Add again after Undo, which opens the card as it was left", async () => {
    renderComponent(<Home block={card()} />);
    await press(/^1 Large eggs/);
    await press(/^Foods/);
    step("Large eggs", "increment");
    api.mockResolvedValueOnce(ok({ status: "saved", receipt: RECEIPT }));
    await press("Log 2 Large eggs, 144 calories");
    await fold();
    api.mockResolvedValueOnce(ok({ status: "live" }));
    await press(/^Undo/);
    expect(screen.getByText("Taken out of your food log")).toBeTruthy();
    expect(screen.queryByText(FOOD)).toBeNull();
    await fold();
    expect(focused.at(-1)).toBe("Taken out of your food log");

    await press(/^Add again/);
    expect(screen.queryByText("Taken out of your food log")).toBeNull();
    expect(
      screen.getByRole("button", { name: "Log 2 Large eggs, 144 calories" }),
    ).toBeTruthy();
    // Its row, a button: TalkBack ignores a plain view.
    await fold();
    expect(focused.at(-1)).toBe("2 Large eggs, 144 cal · Breakfast · Today");
    // Reopening saves nothing by itself.
    expect(api).toHaveBeenCalledTimes(2);
  });

  it("can be saved again, and says so", async () => {
    renderComponent(<Home block={card()} />);
    await save();
    await fold();
    api.mockResolvedValueOnce(ok({ status: "live" }));
    await press(/^Undo/);
    await press(/^Add again/);
    await save();
    await fold();
    expect(screen.getByText(LINE)).toBeTruthy();
    expect(screen.queryByText("Taken out of your food log")).toBeNull();
  });

  it("has no Add again once a newer card took its place", async () => {
    renderComponent(<Home block={card()} />);
    await save();
    await fold();
    api.mockResolvedValueOnce(ok({ status: "expired" }));
    await press(/^Undo/);
    expect(screen.getByText("Taken out of your food log")).toBeTruthy();
    expect(screen.queryByText("Add again")).toBeNull();
  });

  it("stays after a failed save, says nothing changed, and tries again", async () => {
    renderComponent(<Home block={card()} />);
    api.mockRejectedValueOnce(new ApiError("500: x", undefined, 500));
    await press(LOG);
    expect(screen.getByText(FOOD)).toBeTruthy();
    expect(screen.getByText("That didn't save. Nothing changed.")).toBeTruthy();
    expect(invalidate).not.toHaveBeenCalled();
    api.mockResolvedValueOnce(ok({ status: "saved", receipt: RECEIPT }));
    await press(`Try again: ${LOG}`);
    await fold();
    expect(screen.getByText(LINE)).toBeTruthy();
  });

  it("reads the card again when the server refused it", async () => {
    renderComponent(<Home block={card()} />);
    api.mockRejectedValueOnce(new ApiError("409: x", "CARD_LOCKED", 409));
    await press(LOG);
    expect(
      screen.getByText("This card was replaced by a newer one."),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Try again/ })).toBeNull();
    expect(invalidate).toHaveBeenCalled();
  });

  it("keeps Undo after an undo that failed, but not when it is too late", async () => {
    renderComponent(<Home block={card()} />);
    await save();
    await fold();
    api.mockRejectedValueOnce(new ApiError("500: x", undefined, 500));
    await press(/^Undo/);
    expect(screen.getByText("That wasn't undone. Try again.")).toBeTruthy();
    api.mockRejectedValueOnce(new ApiError("409: x", "UNDO_EXPIRED", 409));
    await press(/^Undo/);
    expect(screen.getByText("It's too late to undo this.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Undo/ })).toBeNull();
    expect(screen.getByText(LINE)).toBeTruthy();
  });

  it("says it was undone when the first Undo worked but its answer was lost", async () => {
    const view = renderComponent(<Home block={card()} />);
    await save();
    await fold();
    api.mockRejectedValueOnce(new TypeError("Network request failed"));
    await press(/^Undo/);
    expect(screen.getByText(/^Can't tell if that was undone/)).toBeTruthy();
    api.mockRejectedValueOnce(new ApiError("409: x", "CARD_NOT_SAVED", 409));
    await press(/^Undo/);
    expect(screen.getByText("Taken out of your food log")).toBeTruthy();
    expect(screen.queryByText("This card isn't saved.")).toBeNull();
    // The same once the chat is read again, and it can be saved again.
    view.rerender(<Home block={card({ status: "live" })} />);
    await press(/^Add again/);
    expect(screen.getByRole("button", { name: LOG })).toBeTruthy();
  });

  it("reads the card again when a save's answer was lost, and keeps Undo if it landed", async () => {
    const view = renderComponent(<Home block={card()} />);
    api.mockRejectedValueOnce(new TypeError("Network request failed"));
    await press(LOG);
    expect(screen.getByText(/^Can't tell if that saved/)).toBeTruthy();
    expect(invalidate).toHaveBeenCalled();
    view.rerender(<Home block={card({ status: "saved", receipt: RECEIPT })} />);
    await fold();
    expect(screen.getByText(LINE)).toBeTruthy();
    expect(screen.getByRole("button", { name: /^Undo/ })).toBeTruthy();
  });

  it("keeps Undo for a save that landed, also after a retry while offline", async () => {
    const view = renderComponent(<Home block={card()} />);
    api.mockRejectedValueOnce(new TypeError("Network request failed"));
    await press(LOG);
    onlineManager.setOnline(false);
    try {
      await press(/^Try again/);
    } finally {
      onlineManager.setOnline(true);
    }
    expect(screen.getByText(/^You're offline/)).toBeTruthy();
    view.rerender(<Home block={card({ status: "saved", receipt: RECEIPT })} />);
    await fold();
    expect(screen.getByText(LINE)).toBeTruthy();
    expect(screen.getByRole("button", { name: /^Undo/ })).toBeTruthy();
  });

  it("shows a save that landed also when the card was undone before", async () => {
    const view = renderComponent(<Home block={card()} />);
    await save();
    await fold();
    api.mockResolvedValueOnce(ok({ status: "live" }));
    await press(/^Undo/);
    await press(/^Add again/);
    api.mockRejectedValueOnce(new TypeError("Network request failed"));
    await press(LOG);
    expect(screen.getByText(/^Can't tell if that saved/)).toBeTruthy();
    // The amount was changed in between: not the first save's line.
    view.rerender(
      <Home
        block={card({
          status: "saved",
          receipt: "✓ Logged to Breakfast · 144 cal",
        })}
      />,
    );
    await fold();
    expect(screen.getByText("Logged to Breakfast · 144 cal")).toBeTruthy();
    expect(screen.queryByText(LINE)).toBeNull();
    expect(screen.getByRole("button", { name: /^Undo/ })).toBeTruthy();
  });

  it("does not say it saved when the chat still shows the save before", async () => {
    const view = renderComponent(<Home block={card()} />);
    await save();
    await fold();
    const old = card({ status: "saved", receipt: RECEIPT });
    view.rerender(<Home block={old} />);
    // From here on the chat can't be read: it keeps saying "saved".
    chat.read = false;
    api.mockResolvedValueOnce(ok({ status: "live" }));
    await press(/^Undo/);
    await press(/^Add again/);
    api.mockRejectedValueOnce(new TypeError("Network request failed"));
    await press(LOG);
    await fold();
    expect(screen.getByText(/^Can't tell if that saved/)).toBeTruthy();
    expect(screen.queryByText("Logged")).toBeNull();
    expect(screen.queryByText(LINE)).toBeNull();
    expect(screen.getByRole("button", { name: /^Try again/ })).toBeTruthy();
  });

  it("shows a lost save that landed when a later read says so", async () => {
    const view = renderComponent(<Home block={card()} />);
    await save();
    await fold();
    api.mockResolvedValueOnce(ok({ status: "live" }));
    await press(/^Undo/);
    await press(/^Add again/);
    // The read right after the lost save fails too.
    chat.read = false;
    api.mockRejectedValueOnce(new TypeError("Network request failed"));
    await press(LOG);
    expect(screen.getByText(/^Can't tell if that saved/)).toBeTruthy();
    view.rerender(
      <Home
        block={card({
          status: "saved",
          receipt: "✓ Logged to Breakfast · 144 cal",
        })}
      />,
    );
    await fold();
    expect(screen.getByText("Logged to Breakfast · 144 cal")).toBeTruthy();
    expect(screen.queryByText(/^Can't tell/)).toBeNull();
    expect(screen.getByRole("button", { name: /^Undo/ })).toBeTruthy();
  });

  it("shows a lost save that landed when a later read says the same as before", async () => {
    const view = renderComponent(<Home block={card()} />);
    await save();
    await fold();
    view.rerender(<Home block={card({ status: "saved", receipt: RECEIPT })} />);
    // From here on the chat can't be read: it keeps saying "saved".
    chat.read = false;
    api.mockResolvedValueOnce(ok({ status: "live" }));
    await press(/^Undo/);
    await press(/^Add again/);
    api.mockRejectedValueOnce(new TypeError("Network request failed"));
    await press(LOG);
    expect(screen.getByText(/^Can't tell if that saved/)).toBeTruthy();
    // The card can be scrolled away when the read comes.
    view.unmount();
    await chatRead();
    renderComponent(
      <Home block={card({ status: "saved", receipt: RECEIPT })} />,
    );
    await fold();
    expect(screen.queryByText(/^Can't tell/)).toBeNull();
    expect(screen.getByText(LINE)).toBeTruthy();
    expect(screen.getByRole("button", { name: /^Undo/ })).toBeTruthy();
  });

  it("stays unsure when the chat changed only while it was saving", async () => {
    // Undone here, and the chat still says the save before.
    const view = renderComponent(<Home block={card()} />);
    await save();
    await fold();
    view.rerender(<Home block={card({ status: "saved", receipt: RECEIPT })} />);
    chat.read = false;
    api.mockResolvedValueOnce(ok({ status: "live" }));
    await press(/^Undo/);
    await press(/^Add again/);
    let fail: (err: Error) => void = () => {};
    api.mockReturnValueOnce(
      new Promise((_, reject) => {
        fail = reject;
      }),
    );
    await press(LOG);
    // The read after the Undo arrives now: it says nothing about this save.
    view.rerender(<Home block={card()} />);
    await act(async () => fail(new TypeError("Network request failed")));
    expect(screen.getByText(/^Can't tell if that saved/)).toBeTruthy();
    // Seen while it tries again, when the error no longer hides it.
    api.mockReturnValueOnce(new Promise(() => {}));
    await press(/^Try again/);
    expect(screen.queryByText("Not saved yet")).toBeNull();
  });

  it.each([true, false])(
    "opens fresh after a lost save that landed was undone (first read worked: %s)",
    async (read) => {
      chat.read = read;
      const view = renderComponent(<Home block={card()} />);
      api.mockRejectedValueOnce(new TypeError("Network request failed"));
      await press(LOG);
      view.rerender(
        <Home block={card({ status: "saved", receipt: RECEIPT })} />,
      );
      await fold();
      api.mockResolvedValueOnce(ok({ status: "live" }));
      await press(/^Undo/);
      await press(/^Add again/);
      expect(screen.getByRole("button", { name: LOG })).toBeTruthy();
      expect(screen.getByText("Not saved yet")).toBeTruthy();
      expect(screen.queryByText(/^Can't tell/)).toBeNull();
    },
  );

  it("still offers a save that never landed after an Undo and Add again", async () => {
    const view = renderComponent(<Home block={card()} />);
    await save();
    await fold();
    api.mockResolvedValueOnce(ok({ status: "live" }));
    await press(/^Undo/);
    await press(/^Add again/);
    api.mockRejectedValueOnce(new TypeError("Network request failed"));
    await press(LOG);
    view.rerender(<Home block={card({ status: "live" })} />);
    await fold();
    expect(screen.queryByText("Taken out of your food log")).toBeNull();
    expect(screen.getByRole("button", { name: /^Try again/ })).toBeTruthy();
  });

  it("sends nothing while offline, and says nothing changed", async () => {
    onlineManager.setOnline(false);
    try {
      renderComponent(<Home block={card()} />);
      await press(LOG);
      expect(screen.getByText("You're offline. Nothing changed.")).toBeTruthy();
      expect(api).not.toHaveBeenCalled();
    } finally {
      onlineManager.setOnline(true);
    }
    // Back online, the same card does send.
    api.mockResolvedValueOnce(ok({ status: "saved", receipt: RECEIPT }));
    await press(/^Try again/);
    expect(api).toHaveBeenCalledTimes(1);
  });

  it("says a card that ran out closed with nothing saved", () => {
    renderComponent(<Home block={card({ status: "expired" })} />);
    expect(screen.getByText("Large eggs · Breakfast")).toBeTruthy();
    expect(screen.getByText("Closed · nothing was saved")).toBeTruthy();
    expect(screen.queryByText("Ask again")).toBeNull();
  });

  it("starts a closed allergy card's line with a capital", () => {
    renderComponent(
      <Home
        block={card({
          kind: "allergy",
          payload: { allergen: "tree_nuts" },
          status: "expired",
        })}
      />,
    );
    expect(screen.getByText("Tree nuts allergy")).toBeTruthy();
  });

  it("asks again from a closed card, not from a replaced one", async () => {
    const ask = { onPress: vi.fn(), disabled: false };
    const view = renderComponent(
      <Home block={card({ status: "expired" })} askAgain={ask} />,
    );
    await press(/^Ask again/);
    expect(ask.onPress).toHaveBeenCalledTimes(1);
    // That button goes once it was sent; the line stays.
    expect(focused).toEqual([
      "Large eggs · Breakfast. Closed · nothing was saved",
    ]);
    view.rerender(
      <Home
        block={card({ status: "expired" })}
        askAgain={{ ...ask, disabled: true }}
      />,
    );
    await press(/^Ask again/);
    expect(ask.onPress).toHaveBeenCalledTimes(1);
    view.rerender(<Home block={card({ status: "replaced" })} askAgain={ask} />);
    expect(screen.getByText("Replaced by a newer card")).toBeTruthy();
    expect(screen.queryByText("Ask again")).toBeNull();
  });

  it("does not take the screen reader when a card closes by itself", async () => {
    const view = renderComponent(<Home block={card()} />);
    view.rerender(<Home block={card({ status: "expired" })} />);
    await fold();
    expect(screen.getByText("Closed · nothing was saved")).toBeTruthy();
    expect(focused).toEqual([]);
  });
});

describe("the plan card in the new home", () => {
  const dish = (id: number, title: string, calories: number) => ({
    source: "mine" as const,
    id,
    title,
    calories,
    protein: 30,
  });
  const plan = card({
    kind: "plan",
    payload: {
      rows: [
        {
          plannedDate: "2026-12-23",
          mealType: "dinner",
          recipe: {
            ...dish(1, "Bean chili", 560),
            imageUrl: "https://x.test/chili.jpg",
          },
          alternatives: [dish(2, "Fish tacos", 540)],
          alreadyPlanned: "Leftover curry",
        },
        {
          plannedDate: "2026-12-24",
          mealType: "dinner",
          recipe: dish(3, "Tomato pasta", 610),
          alternatives: [],
          alreadyPlanned: null,
        },
      ],
      shoppingListId: null,
    },
  });
  const row = (name: RegExp) => screen.getByRole("button", { name });
  beforeEach(() => {
    focused.length = 0;
    clearCardMemory();
  });

  it("shows each meal as one row, closed, with what it would sit beside", () => {
    renderComponent(<Home block={plan} />);
    const chili = row(/^Wed.*dinner, Bean chili, 560 cal/i);
    expect(chili.getAttribute("aria-expanded")).toBe("false");
    // Whether to save turns on it, so it shows without opening the row.
    expect(chili.getAttribute("aria-label")).toContain(
      "Already planned: Leftover curry",
    );
    expect(screen.getByText("Already planned: Leftover curry")).toBeTruthy();
    expect(screen.queryByText("Remove")).toBeNull();
    expect(screen.queryByText(/Fish tacos/)).toBeNull();
  });

  it("opens to the other choices, and shows the one picked", () => {
    renderComponent(<Home block={plan} />);
    fireEvent.click(row(/^Wed.*Bean chili/));
    expect(row(/Bean chili, 560/).getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(screen.getByRole("radio", { name: "Fish tacos, 540 cal" }));
    expect(row(/Fish tacos, 540/).getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByText("Bean chili")).toBeNull();
    // The card's own row follows.
    expect(row(/^Fish tacos, Tomato pasta, Dinner Wed/)).toBeTruthy();
  });

  it("keeps saying what a removed meal would sit beside", () => {
    renderComponent(<Home block={plan} />);
    fireEvent.click(row(/^Wed.*Bean chili/));
    fireEvent.click(row(/^Remove Bean chili$/));
    expect(
      screen.getByLabelText(
        /Bean chili, removed, Already planned: Leftover curry$/,
      ),
    ).toBeTruthy();
  });

  it("takes a meal off, and puts it back", () => {
    renderComponent(<Home block={plan} />);
    fireEvent.click(row(/^Thu.*Tomato pasta/));
    fireEvent.click(row(/^Remove Tomato pasta$/));
    expect(row(/^Meals, 1$/)).toBeTruthy();
    expect(row(/^Bean chili, Dinner Wed/)).toBeTruthy();
    expect(row(/^Add 1 dinner to plan$/)).toBeTruthy();
    fireEvent.click(row(/^Add back Tomato pasta$/));
    expect(row(/^Bean chili, Tomato pasta, Dinner Wed/)).toBeTruthy();
  });

  it("keeps the screen reader on the meal when the pressed button goes", () => {
    renderComponent(<Home block={plan} />);
    fireEvent.click(row(/^Wed.*Bean chili/));
    fireEvent.click(screen.getByRole("radio", { name: "Fish tacos, 540 cal" }));
    expect(focused).toHaveLength(1);
    expect(focused[0]).toContain("Fish tacos, 540 cal");
    fireEvent.click(row(/Fish tacos, 540/));
    fireEvent.click(row(/^Remove Fish tacos$/));
    expect(focused.at(-1)).toContain("Fish tacos, removed");
    fireEvent.click(row(/^Add back Fish tacos$/));
    expect(focused.at(-1)).toContain("Fish tacos, 540 cal");
    expect(focused).toHaveLength(3);
    // Opening another meal closes this one; the reader is on the other.
    fireEvent.click(row(/Fish tacos, 540/));
    fireEvent.click(row(/^Thu.*Tomato pasta/));
    expect(focused).toHaveLength(3);
  });

  it("has its shopping in a part of its own, which says whether it is on", () => {
    const { rows } = plan.payload as PlanCardPayload;
    renderComponent(
      <Home
        block={{
          ...plan,
          payload: {
            rows,
            shoppingListId: null,
            shopping: {
              lists: [{ id: 7, title: "Weekly shop" }],
              defaultListId: 7,
              newListName: "This week",
              ingredients: {},
            },
          },
        }}
      />,
    );
    expect(row(/^Meals, 2$/).getAttribute("aria-expanded")).toBe("true");
    const shopping = row(/^Shopping, On$/);
    expect(shopping.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(shopping);
    // One part at a time.
    expect(row(/^Meals, 2$/).getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(
      screen.getByRole("radio", { name: "New list (This week)" }),
    );
    expect(row(/to a new list, This week/)).toBeTruthy();
    fireEvent.click(screen.getByRole("checkbox", { name: /shopping/i }));
    expect(row(/^Shopping, Off$/)).toBeTruthy();
    expect(row(/^Add 2 dinners to plan$/)).toBeTruthy();
  });

  it("has a part for the shopping on the user's own list, off at first", () => {
    const { rows } = plan.payload as PlanCardPayload;
    renderComponent(
      <Home block={{ ...plan, payload: { rows, shoppingListId: 7 } }} />,
    );
    fireEvent.click(row(/^Shopping, Off$/));
    fireEvent.click(screen.getByRole("checkbox", { name: /shopping/i }));
    expect(row(/^Shopping, On$/)).toBeTruthy();
  });

  it("has no shopping part when the card has none", () => {
    renderComponent(<Home block={plan} />);
    expect(screen.queryByRole("button", { name: /^Shopping/ })).toBeNull();
  });
});

describe("the grocery card in the new home", () => {
  const names = ["Red lentils", "Canned tomatoes", "Coconut milk", "Spinach"];
  const groceries = card({
    kind: "grocery",
    payload: {
      items: names.map((name) => ({
        name,
        quantity: "1",
        unit: null,
        ticked: true,
      })),
      lists: [{ id: 7, title: "Weekly shop" }],
      defaultListId: 7,
      newListName: "Lentil stew",
    },
  });
  const row = (name: RegExp) => screen.getByRole("button", { name });
  beforeEach(() => {
    api.mockReset();
    clearCardMemory();
    resetWriteCardSessions();
  });

  it("starts at its items, with the list in a part of its own", () => {
    renderComponent(<Home block={groceries} />);
    expect(row(/^Items, 4$/).getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(screen.getByRole("checkbox", { name: /Spinach/ }));
    expect(row(/^Items, 3$/)).toBeTruthy();
    expect(row(/^Add 3 items$/)).toBeTruthy();
    const list = row(/^Which list, Weekly shop$/);
    fireEvent.click(list);
    expect(row(/^Items, 3$/).getAttribute("aria-expanded")).toBe("false");
    expect(screen.getByRole("radiogroup", { name: "Which list" })).toBeTruthy();
  });

  it("saves the items and the list as they were picked", async () => {
    api.mockResolvedValueOnce(ok({ status: "saved", receipt: "✓ Added" }));
    renderComponent(<Home block={groceries} />);
    fireEvent.click(screen.getByRole("checkbox", { name: /Spinach/ }));
    fireEvent.click(row(/^Which list/));
    fireEvent.click(
      screen.getByRole("radio", { name: "New list (Lentil stew)" }),
    );
    expect(row(/^Which list, New list$/)).toBeTruthy();
    expect(row(/To a new list, Lentil stew/)).toBeTruthy();
    await press(/^Add 3 items$/);
    expect(api.mock.calls[0][2]).toEqual({
      edits: { ticked: [true, true, true, false], listId: "new" },
    });
  });
});

describe("the other save cards in the new home", () => {
  const row = (name: RegExp | string) => screen.getByRole("button", { name });
  beforeEach(() => {
    api.mockReset();
    clearCardMemory();
    resetWriteCardSessions();
  });

  const pantryRow = (action: "add" | "use" | "remove", name: string) => ({
    action,
    name,
    itemId: action === "add" ? null : 4,
    quantity: "1",
    unit: null,
    held: null,
    all: false,
    expiresInDays: null,
  });
  it.each<[string, Partial<WriteCardBlock>]>([
    [
      "Changes, 2",
      {
        kind: "pantry",
        payload: {
          rows: [pantryRow("add", "eggs"), pantryRow("remove", "milk")],
        },
      },
    ],
    [
      "Daily goals",
      {
        kind: "goals",
        payload: { rows: [{ key: "calories", current: 1800, proposed: 2000 }] },
      },
    ],
    ["How severe is it?", { kind: "allergy", payload: { allergen: "milk" } }],
    [
      "How severe is it?",
      { kind: "family", payload: { name: "Sam", allergens: ["milk"] } },
    ],
    [
      "Which ones",
      {
        kind: "reminders",
        payload: { changes: [{ key: "meal-log", on: true }] },
      },
    ],
  ])("opens at %s", (part, over) => {
    renderComponent(<Home block={card(over)} />);
    expect(row(part).getAttribute("aria-expanded")).toBe("true");
  });

  it("counts only the pantry changes still ticked", () => {
    renderComponent(
      <Home
        block={card({
          kind: "pantry",
          payload: {
            rows: [pantryRow("add", "eggs"), pantryRow("remove", "milk")],
          },
        })}
      />,
    );
    fireEvent.click(screen.getByRole("checkbox", { name: /milk/ }));
    expect(row("Changes, 1")).toBeTruthy();
  });

  it("is a row alone for a person with no allergies", () => {
    renderComponent(
      <Home
        block={card({
          kind: "family",
          payload: { name: "Sam", allergens: [] },
        })}
      />,
    );
    expect(screen.queryByText("How severe is it?")).toBeNull();
    // Save is the only thing to press.
    expect(screen.getAllByRole("button")).toHaveLength(1);
  });

  it("saves a person only once each allergy has a severity", async () => {
    api.mockResolvedValueOnce(ok({ status: "saved", receipt: "✓ Added" }));
    renderComponent(
      <Home
        block={card({
          kind: "family",
          payload: { name: "Sam", allergens: ["milk", "eggs"] },
        })}
      />,
    );
    const saveButton = screen
      .getAllByRole("button")
      .at(-1) as HTMLButtonElement;
    const pick = (name: string) =>
      fireEvent.click(screen.getByRole("radio", { name }));
    pick("Severe, Dairy/Milk allergy");
    expect(saveButton.disabled).toBe(true);
    pick("Mild, Eggs allergy");
    expect(saveButton.disabled).toBe(false);
    await act(async () => void fireEvent.click(saveButton));
    expect(api.mock.calls[0][2]).toEqual({
      edits: { severities: ["severe", "mild"] },
    });
  });
});
