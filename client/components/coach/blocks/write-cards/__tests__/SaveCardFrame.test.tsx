// @vitest-environment jsdom
// Line stage 4: the frame of every save card. What it keeps back until it was
// seen, what it remembers, and how it folds. WriteCard.home.test.tsx has the
// rest of a save's life, on a food card.
import React, { useState } from "react";
import { act, fireEvent, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderComponent } from "../../../../../../test/utils/render-component";
import { reactProps } from "../../../../../../test/utils/react-props";
import { ApiError } from "@/lib/api-error";
import { CardPressContext } from "@/components/coach/card-press-context";
import { clearCardMemory } from "@/components/kit/card-memory";
import WriteCard from "../WriteCard";
import { resetWriteCardSessions } from "../write-card-session";
import type {
  FoodCardPayload,
  WriteCardBlock,
  WriteCardEdits,
  WriteCardKind,
  WriteCardPayload,
} from "@shared/schemas/coach-write-cards";

const { api, focused, pan } = vi.hoisted(() => ({
  api: vi.fn(),
  focused: [] as string[],
  pan: { current: null as unknown },
}));
vi.mock("@/lib/query-client", () => ({
  apiRequest: (...args: unknown[]) => api(...args),
  resolveImageUrl: (url: string | null | undefined) => url ?? null,
}));
vi.mock("@/lib/a11y-focus", () => ({
  focusForScreenReader: (ref: { current: HTMLElement | null }) => {
    focused.push(ref.current?.getAttribute("aria-label") ?? "nothing");
  },
}));
vi.mock("react-native-gesture-handler", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  usePanGesture: (config: unknown) => (pan.current = config),
}));

const block = (
  kind: WriteCardKind,
  payload: WriteCardPayload,
): WriteCardBlock => ({
  type: "write_card",
  cardId: "7a2c3b9e-1a2b-4c3d-8e9f-0a1b2c3d4e5f",
  kind,
  status: "live",
  payload,
});
const food = (...names: string[]) =>
  block("food", {
    items: names.map((name) => ({
      name,
      unitLabel: "piece",
      perUnit: { calories: 50, protein: 1, carbs: 1, fat: 1 },
      count: 1,
      source: "lookup",
    })),
    mealType: "breakfast",
    day: "today",
  } satisfies FoodCardPayload);
const FIVE = ["porridge", "blueberries", "honey", "walnuts", "milk"];
const grocery = (names = ["milk", "bread"]) =>
  block("grocery", {
    items: names.map((name) => ({
      name,
      quantity: null,
      unit: null,
      ticked: true,
    })),
    lists: [{ id: 5, title: "Weekly shop" }],
    defaultListId: 5,
    newListName: "Groceries",
  });
const RECEIPT = "✓ Added 2 items to Weekly shop";
const LINE = "Added 2 items to Weekly shop";

/** The chat keeps the edits, so they outlive the row. */
let kept: WriteCardEdits = {};
function Home({ block: b }: { block: WriteCardBlock }) {
  const [edits, setEdits] = useState<WriteCardEdits>(kept);
  return (
    <WriteCard
      block={b}
      edits={edits}
      onEdit={(e) => {
        kept = e;
        setEdits(e);
      }}
      home
    />
  );
}
const ok = (body: unknown) => ({ json: () => Promise.resolve(body) });
const button = (name: string | RegExp) =>
  screen.queryByRole("button", { name });
const press = (name: string | RegExp) =>
  act(async () => void fireEvent.click(button(name) as HTMLElement));
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const isOpen = (name: string | RegExp) =>
  button(name)?.getAttribute("aria-expanded");
const LOG = /^Log /;

beforeEach(() => {
  vi.useFakeTimers();
  api.mockReset();
  focused.length = 0;
  kept = {};
  resetWriteCardSessions();
  clearCardMemory();
  return () => vi.useRealTimers();
});

describe("a food card's numbers", () => {
  it("is one stop for a screen reader, its rolling number included", () => {
    renderComponent(<Home block={food("toast")} />);
    const hidden = screen
      .getByLabelText("50")
      .closest<HTMLElement>('[aria-hidden="true"]');
    // Inside the row, which still reads it.
    expect(hidden).not.toBeNull();
    expect(button(/^1 toast, 50 cal/)?.contains(hidden)).toBe(true);
  });

  it.each([
    [1, 6],
    [5, 10],
    [15, 20],
  ])("slides one food that came as %i from 1 to %i", async (count, max) => {
    const one = food("toast");
    (one.payload as FoodCardPayload).items[0].count = count;
    renderComponent(<Home block={one} />);
    await press(/^\d+ toast, /);
    await press(/^Foods/);
    const slider = screen.getByLabelText("toast");
    expect(reactProps(slider).accessibilityValue).toMatchObject({
      min: 1,
      max,
      now: count,
    });
  });
});

describe("when Save shows", () => {
  it("is there at once when the row says it all, and the card is closed", () => {
    renderComponent(<Home block={food("toast")} />);
    expect(isOpen(/^1 toast/)).toBe("false");
    expect(button(LOG)).not.toBeNull();
    expect(screen.getByText("Not saved yet")).toBeTruthy();
  });

  it("starts at what the row can't say, with Save", () => {
    renderComponent(<Home block={food(...FIVE)} />);
    expect(isOpen(/^Foods/)).toBe("true");
    expect(button(LOG)).not.toBeNull();
  });

  it("stays after the card is closed by hand, and after the list redrew it", async () => {
    const view = renderComponent(<Home block={food(...FIVE)} />);
    fireEvent.click(screen.getByLabelText("More honey"));
    await press(/^Meal/);
    fireEvent.click(screen.getByText("Lunch"));
    fireEvent.click(screen.getByText("Yesterday"));
    await press(/^1 porridge/);
    expect(isOpen(/^1 porridge/)).toBe("false");
    expect(button(LOG)).not.toBeNull();
    view.unmount();
    renderComponent(<Home block={food(...FIVE)} />);
    expect(isOpen(/^1 porridge.*300 cal · Lunch · Yesterday$/)).toBe("false");
    expect(button(LOG)).not.toBeNull();
    expect(api).not.toHaveBeenCalled();
  });

  it("never cuts what the row says", () => {
    renderComponent(<Home block={food("toast")} />);
    expect(
      reactProps(screen.getByText("1 toast")).numberOfLines,
    ).toBeUndefined();
  });

  it("tells the chat what was pressed, so it stays in view", async () => {
    const pressed = vi.fn();
    renderComponent(
      <CardPressContext value={pressed}>
        <Home block={food("toast")} />
      </CardPressContext>,
    );
    await press(/^1 toast/);
    expect(pressed).toHaveBeenCalledOnce();
  });

  it("is off, and says why, when nothing is selected", async () => {
    renderComponent(<Home block={food("toast", "jam")} />);
    await press(/^1 toast/);
    await press(/^Foods/);
    fireEvent.click(screen.getByLabelText(/^(Fewer|Less) toast$/));
    fireEvent.click(screen.getByLabelText(/^(Fewer|Less) jam$/));
    expect(screen.getByText("Nothing selected")).toBeTruthy();
    expect(
      button("Nothing selected to log")?.getAttribute("aria-disabled"),
    ).toBe("true");
  });
});

describe("a card with a button", () => {
  const ADD = "Add 2 items";
  it("folds, shows green on the line for a second, then the receipt", async () => {
    renderComponent(<Home block={grocery()} />);
    api.mockResolvedValueOnce(ok({ status: "saved", receipt: RECEIPT }));
    await press(ADD);
    // No tick to hold: only food slides.
    expect(screen.getByText("Added to your list")).toBeTruthy();
    expect(button(ADD)).toBeNull();
    expect(screen.queryByText("milk, bread")).toBeNull();
    await wait(1000);
    expect(screen.queryByText("Added to your list")).toBeNull();
    expect(screen.getByText(LINE)).toBeTruthy();
    await wait(1000);
    expect(focused).toEqual([LINE]);
  });

  it("stays after a failed save, says nothing changed, and tries again", async () => {
    renderComponent(<Home block={grocery()} />);
    api.mockRejectedValueOnce(new ApiError("500: x", undefined, 500));
    await press(ADD);
    expect(screen.getByText("That didn't save. Nothing changed.")).toBeTruthy();
    expect(screen.queryByText("Not saved yet")).toBeNull();
    api.mockRejectedValueOnce(new TypeError("Network request failed"));
    await press(`Try again: ${ADD}`);
    expect(screen.getByText(/^Can't tell if that saved/)).toBeTruthy();
    expect(button(`Try again: ${ADD}`)).not.toBeNull();
  });

  it("undoes, and opens again as it was left", async () => {
    renderComponent(<Home block={grocery()} />);
    await press(/^milk, bread/);
    await press(/^Items/);
    api.mockResolvedValueOnce(ok({ status: "saved", receipt: RECEIPT }));
    await press(ADD);
    await wait(2500);
    api.mockResolvedValueOnce(ok({ status: "live" }));
    await press(/^Undo/);
    expect(screen.getByText("Taken off your list")).toBeTruthy();
    await press(/^Add again/);
    await wait(2500);
    expect(isOpen(/^Items/)).toBe("true");
    expect(focused.at(-1)).toBe("milk, bread, To Weekly shop");
  });

  it("locks the card, not the button, while it saves", async () => {
    renderComponent(<Home block={grocery()} />);
    api.mockReturnValueOnce(new Promise(() => {}));
    await press(ADD);
    expect(screen.getByText("Saving…")).toBeTruthy();
    // Its line's place is kept, so the card doesn't hop as it starts.
    expect(screen.queryByText("Not saved yet")).toBeNull();
    expect(screen.getByTestId("save-card-line-space")).toBeTruthy();
    const box = button(/^milk, bread/)?.parentElement as HTMLElement;
    expect(reactProps(box).pointerEvents).toBe("none");
  });

  it("saves an allergy only once its severity is chosen", async () => {
    renderComponent(<Home block={block("allergy", { allergen: "milk" })} />);
    expect(isOpen(/^How severe is it/)).toBe("true");
    // The part's own title asks it: not a second time above the choices.
    expect(screen.getAllByText("How severe is it?")).toHaveLength(1);
    const save = "Add to allergies";
    expect(button(save)?.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(screen.getByText("Severe"));
    expect(button(save)?.getAttribute("aria-disabled")).not.toBe("true");
    expect(button("Add milk to your allergies, Severe")).not.toBeNull();
  });
});

describe("the tick on the handle", () => {
  it("doesn't leave from under a finger that slides it back", async () => {
    renderComponent(<Home block={food("toast")} />);
    api.mockResolvedValueOnce(ok({ status: "saved", receipt: "✓ Logged" }));
    await press(LOG);
    await wait(550);
    const slide = pan.current as {
      onActivate: (e: object) => void;
      onDeactivate: (e: object) => void;
    };
    act(() => slide.onActivate({ translationX: 0 }));
    await wait(900);
    expect(screen.getByText("Slide back to undo")).toBeTruthy();
    // Let go halfway: the tick shows its time again, then folds.
    act(() =>
      (pan.current as typeof slide).onDeactivate({
        canceled: true,
        velocityX: 0,
      }),
    );
    await wait(599);
    expect(screen.getByText("Slide back to undo")).toBeTruthy();
    await wait(2);
    expect(screen.queryByText("Slide back to undo")).toBeNull();
  });

  it("still folds after a card went away under a finger", async () => {
    const view = renderComponent(<Home block={food("toast")} />);
    const slide = pan.current as { onActivate: (e: object) => void };
    act(() => slide.onActivate({ translationX: 0 }));
    view.rerender(<Home block={{ ...food("toast"), status: "expired" }} />);
    view.rerender(<Home block={food("toast")} />);
    api.mockResolvedValueOnce(ok({ status: "saved", receipt: "✓ Logged" }));
    await press(LOG);
    await wait(601);
    expect(screen.queryByText("Slide back to undo")).toBeNull();
  });

  it("isn't drawn for a food the Coach logged by itself", () => {
    renderComponent(
      <Home
        block={{
          ...food("toast"),
          status: "saved",
          loggedAtOnce: true,
          receipt: "✓ Logged to Breakfast · 50 cal",
        }}
      />,
    );
    expect(screen.queryByText(/Slide/)).toBeNull();
    expect(screen.queryByText("Logged")).toBeNull();
    expect(screen.getByText("Logged to Breakfast · 50 cal")).toBeTruthy();
    expect(button(/^Undo/)).not.toBeNull();
  });
});
