// @vitest-environment jsdom
import React from "react";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import {
  onlineManager,
  QueryClient,
  QueryClientProvider,
} from "@tanstack/react-query";
import { renderComponent } from "../../../../../test/utils/render-component";
import { COMPOSED_CARD_SAMPLES } from "@shared/constants/composed-card-samples";
import {
  composedCardBlockSchema,
  type ComposedButton,
  type ComposedCardBlock,
  type ComposedUsed,
} from "@shared/schemas/composed-card";
import { composedTapSchema } from "@shared/schemas/composed-tap";
import { ErrorCode } from "@shared/constants/error-codes";
import { ApiError } from "@/lib/api-error";
import { focusForScreenReader } from "@/lib/a11y-focus";
import { COACH_TIMELINE_KEY } from "@/hooks/useCoachTimeline";
import { messageSent, resetButtonUses } from "@/lib/composed-uses";
import { ComposedOpenContext } from "../../composed-open-context";
import BlockRenderer from "..";

const { api, haptic } = vi.hoisted(() => ({ api: vi.fn(), haptic: vi.fn() }));
vi.mock("@/lib/query-client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/query-client")>()),
  apiRequest: api,
}));
vi.mock("@/lib/a11y-focus", () => ({ focusForScreenReader: vi.fn() }));
vi.mock("@/hooks/useLocalToday", () => ({
  useLocalToday: () => "2026-12-24",
}));
vi.mock("@/hooks/useHaptics", () => {
  const haptics = {
    impact: vi.fn(),
    selection: vi.fn(),
    notification: haptic,
    disabled: false,
  };
  return { useHaptics: () => haptics };
});

const { SATURDAY, CHILI, TONIGHT } = COMPOSED_CARD_SAMPLES;
const PLANNED: ComposedUsed = {
  buttonId: "main",
  choice: 0,
  cardId: "3b1f0a52-6d0e-4a55-9c1e-0d5b6f1b7a10",
  receipt: "Lemon salmon is planned for Saturday",
  canUndo: true,
};
const answer = (body: unknown) => ({ json: () => Promise.resolve(body) });
const posted = (path: string) =>
  api.mock.calls.filter(([, p]) => p === path).map(([, , body]) => body);
const TAP = "/api/coach/composed/tap";
const NEEDS = "/api/coach/composed/needs";
const UNDO = `/api/coach/cards/${PLANNED.cardId}/undo`;

let lastMessage = 100;
beforeEach(() => {
  api.mockReset();
  haptic.mockClear();
  vi.mocked(focusForScreenReader).mockClear();
  resetButtonUses();
  // A card's picks are kept by its message.
  lastMessage += 1;
});
afterEach(() => {
  onlineManager.setOnline(true);
  vi.useRealTimers();
});

type RowProps = Partial<React.ComponentProps<typeof BlockRenderer>>;
const onAction = vi.fn();
const onQuickReply = vi.fn(async () => true);
const row = (block: ComposedCardBlock, over: RowProps = {}) => (
  <BlockRenderer
    block={composedCardBlockSchema.parse(block)}
    heroCards
    isActive
    messageId={lastMessage}
    blockIndex={3}
    blockKey={`${lastMessage}-1`}
    onAction={onAction}
    onQuickReply={onQuickReply}
    {...over}
  />
);
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const noButton = (name: string | RegExp) =>
  expect(screen.queryByRole("button", { name })).toBeNull();
const PLAN = "Plan Lemon salmon for dinner on Saturday";
/** A chat of two pages, so its newest is read by itself, drawn or not. */
const chat = () => {
  const client = new QueryClient();
  client.setQueryData(COACH_TIMELINE_KEY, {
    pages: [
      { messages: [{ id: lastMessage }], hasMore: true },
      { messages: [{ id: 1 }], hasMore: false },
    ],
    pageParams: [undefined, lastMessage],
  });
  const inChat = (block: ComposedCardBlock, over?: RowProps) => (
    <QueryClientProvider client={client}>
      {row(block, over)}
    </QueryClientProvider>
  );
  return { client, inChat };
};

describe("a saving button", () => {
  it("sends only where it is, and folds to its receipt with Undo", async () => {
    api.mockResolvedValue(answer(PLANNED));
    renderComponent(row(SATURDAY));
    fireEvent.click(button(PLAN));
    await screen.findByText(PLANNED.receipt);
    const [body] = posted(TAP);
    // What the server accepts, and the card's stored place.
    expect(composedTapSchema.parse(body)).toEqual({
      messageId: lastMessage,
      blockIndex: 3,
      buttonId: "main",
      choice: 0,
      people: null,
    });
    noButton(PLAN);
    expect(button(`Undo: ${PLANNED.receipt}`)).toBeDefined();
    expect(focusForScreenReader).toHaveBeenCalledTimes(1);
    expect(haptic).toHaveBeenCalledWith("success");
  });

  it("saves once however often it is tapped", async () => {
    let done = (_: unknown) => {};
    api.mockReturnValueOnce(new Promise((resolve) => (done = resolve)));
    api.mockResolvedValue(answer({}));
    renderComponent(row(SATURDAY));
    const plan = button(PLAN);
    act(() => {
      plan.click();
      plan.click();
    });
    expect(posted(TAP)).toHaveLength(1);
    expect(screen.getByText("Saving…")).toBeDefined();
    await act(async () => done(answer(PLANNED)));
    expect(screen.getByText(PLANNED.receipt)).toBeDefined();
  });

  it("belongs to the pick: another one can still be planned", async () => {
    api.mockResolvedValue(answer(PLANNED));
    renderComponent(row(SATURDAY));
    fireEvent.click(button(PLAN));
    await screen.findByText(PLANNED.receipt);
    fireEvent.click(screen.getByRole("radio", { name: /^Bean chili/ }));
    expect(screen.queryByText(PLANNED.receipt)).toBeNull();
    expect(button("Plan Bean chili for dinner on Saturday")).toBeDefined();
    // Nothing was done: the screen reader stays on the pick.
    expect(focusForScreenReader).toHaveBeenCalledTimes(1);
  });

  it("keeps its receipt when the row comes back", async () => {
    api.mockResolvedValue(answer(PLANNED));
    const { unmount } = renderComponent(row(SATURDAY));
    fireEvent.click(button(PLAN));
    unmount();
    renderComponent(row(SATURDAY));
    expect(await screen.findByText(PLANNED.receipt)).toBeDefined();
    noButton(PLAN);
  });

  it("stays used when the people change after it", async () => {
    const used = { ...PLANNED, receipt: "2 items added to your list" };
    renderComponent(row({ ...CHILI, used: [used] }));
    fireEvent.click(screen.getByLabelText("More People eating"));
    expect(screen.getByText(used.receipt)).toBeDefined();
    noButton(/groceries/);
  });
});

describe("Undo", () => {
  it("brings the button back, also over a chat read before it", async () => {
    api.mockImplementation((_m: string, path: string) =>
      Promise.resolve(answer(path === TAP ? PLANNED : { status: "expired" })),
    );
    const { rerender } = renderComponent(row(SATURDAY));
    fireEvent.click(button(PLAN));
    fireEvent.click(await screen.findByRole("button", { name: /^Undo/ }));
    expect(
      await screen.findByText("Taken back out of your plan"),
    ).toBeDefined();
    expect(posted(UNDO)).toHaveLength(1);
    expect(button(PLAN)).toBeDefined();
    rerender(row({ ...SATURDAY, used: [PLANNED] }));
    expect(screen.queryByText(PLANNED.receipt)).toBeNull();
    // Saved again: a new save, which that chat can't hide.
    const again = {
      ...PLANNED,
      cardId: "9c5f1f0e-0d8a-4a5f-8a51-2f6f3b7f9d21",
      receipt: "Planned again",
    };
    api.mockResolvedValue(answer(again));
    fireEvent.click(button(PLAN));
    expect(await screen.findByText("Planned again")).toBeDefined();
    expect(screen.queryByText("Taken back out of your plan")).toBeNull();
  });

  it("is over once the server says it is too late", async () => {
    api.mockRejectedValue(new ApiError("409: no", ErrorCode.UNDO_EXPIRED, 409));
    renderComponent(row({ ...SATURDAY, used: [PLANNED] }));
    fireEvent.click(button(/^Undo/));
    expect(await screen.findByRole("alert")).toBeDefined();
    expect(screen.getByText(PLANNED.receipt)).toBeDefined();
    noButton(/^Undo/);
    expect(haptic).toHaveBeenCalledWith("error");
  });

  it("counts as done when an earlier one got through", async () => {
    api.mockRejectedValue(
      new ApiError("409: no", ErrorCode.CARD_NOT_SAVED, 409),
    );
    renderComponent(row({ ...SATURDAY, used: [PLANNED] }));
    fireEvent.click(button(/^Undo/));
    expect(
      await screen.findByText("Taken back out of your plan"),
    ).toBeDefined();
  });

  it("believes the chat when no answer came", async () => {
    const { client, inChat } = chat();
    api.mockResolvedValueOnce(answer(PLANNED));
    api.mockResolvedValue(answer({ messages: [], hasMore: false }));
    renderComponent(inChat(SATURDAY));
    fireEvent.click(button(PLAN));
    await screen.findByText(PLANNED.receipt);
    // It got through, but its answer was lost, and at first the chat too.
    api.mockRejectedValue(new TypeError("Network request failed"));
    fireEvent.click(button(`Undo: ${PLANNED.receipt}`));
    await screen.findByText(/^Can't tell if that was undone/);
    expect(screen.getByText(PLANNED.receipt)).toBeDefined();
    // The next read lists no such save.
    api.mockResolvedValue(answer({ messages: [], hasMore: false }));
    await act(async () => {
      await client.fetchQuery({
        queryKey: COACH_TIMELINE_KEY,
        queryFn: () => ({
          pages: [{ messages: [], hasMore: false }],
          pageParams: [undefined],
        }),
      });
    });
    await waitFor(() => expect(button(PLAN)).toBeDefined());
    expect(screen.queryByText(PLANNED.receipt)).toBeNull();
    expect(screen.getByText("Taken back out of your plan")).toBeDefined();
    expect(focusForScreenReader).toHaveBeenCalledTimes(2);
  });

  const older = { onAction: undefined, onQuickReply: undefined };
  const send = () => act(() => messageSent());

  it("stays for a save made while the Coach answers, until the next message", async () => {
    api.mockResolvedValueOnce(answer(PLANNED));
    api.mockResolvedValue(answer({ status: "expired" }));
    send();
    const { rerender } = renderComponent(
      row(SATURDAY, { replyInFlight: true }),
    );
    fireEvent.click(button(PLAN));
    await screen.findByText(PLANNED.receipt);
    // The answer is there: this is an older reply's card now.
    const read = { ...SATURDAY, used: [PLANNED] };
    rerender(row(read, older));
    fireEvent.click(button(/^Undo/));
    // It says so here too, and the screen reader follows.
    await screen.findByText("Taken back out of your plan");
    expect(focusForScreenReader).toHaveBeenCalledTimes(2);
  });

  it("of such a save ends with the message after it", async () => {
    api.mockResolvedValue(answer(PLANNED));
    send();
    const { rerender } = renderComponent(
      row(SATURDAY, { replyInFlight: true }),
    );
    fireEvent.click(button(PLAN));
    await screen.findByText(PLANNED.receipt);
    rerender(row({ ...SATURDAY, used: [PLANNED] }, older));
    expect(button(/^Undo/)).toBeDefined();
    send();
    noButton(/^Undo/);
    expect(screen.getByText(PLANNED.receipt)).toBeDefined();
  });

  it("ends with the next message, also when that fails, and on older cards", () => {
    const used = { ...SATURDAY, used: [PLANNED] };
    const { rerender } = renderComponent(row(used));
    expect(button(/^Undo/)).toBeDefined();
    rerender(row(used, older));
    expect(screen.getByText(PLANNED.receipt)).toBeDefined();
    expect(screen.queryAllByRole("button")).toHaveLength(0);
    rerender(row(used));
    send();
    noButton(/^Undo/);
    // Nothing in flight any more, and still the newest reply.
    rerender(row(used, { replyInFlight: false }));
    noButton(/^Undo/);
  });
});

describe("a save that fails", () => {
  it("says so and can be tried again", async () => {
    api.mockRejectedValueOnce(new ApiError("500: no", undefined, 500));
    renderComponent(row(SATURDAY));
    fireEvent.click(button(PLAN));
    expect(
      await screen.findByText("That didn't save. Nothing changed."),
    ).toBeDefined();
    expect(haptic).toHaveBeenCalledWith("error");
    api.mockResolvedValue(answer(PLANNED));
    fireEvent.click(button(PLAN));
    expect(await screen.findByText(PLANNED.receipt)).toBeDefined();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("does not claim that nothing changed when no answer came", async () => {
    const { inChat } = chat();
    api.mockRejectedValueOnce(new TypeError("Network request failed"));
    api.mockResolvedValue(answer({ messages: [], hasMore: false }));
    const { rerender } = renderComponent(inChat(SATURDAY));
    fireEvent.click(button(PLAN));
    await screen.findByText(/^Can't tell if that saved/);
    expect(screen.queryByText(/Nothing changed/)).toBeNull();
    // The chat is read again: it knows, and its receipt settles it.
    await waitFor(() =>
      expect(
        api.mock.calls.some(([, path]) => /chat\/timeline/.test(path)),
      ).toBe(true),
    );
    rerender(inChat({ ...SATURDAY, used: [PLANNED] }));
    expect(screen.getByText(PLANNED.receipt)).toBeDefined();
    expect(screen.queryByText(/^Can't tell/)).toBeNull();
    noButton(PLAN);
  });

  it("says so on an older card too, when it was tapped during the answer", async () => {
    let fail = (_: Error) => {};
    api.mockReturnValueOnce(new Promise((_, reject) => (fail = reject)));
    act(() => messageSent());
    const { rerender } = renderComponent(
      row(SATURDAY, { replyInFlight: true }),
    );
    fireEvent.click(button(PLAN));
    rerender(row(SATURDAY, { onAction: undefined }));
    await act(async () => fail(new ApiError("500: no", undefined, 500)));
    expect(screen.getByRole("alert").textContent).toMatch(/didn't save/);
  });

  it("sends nothing offline", async () => {
    onlineManager.setOnline(false);
    renderComponent(row(SATURDAY));
    fireEvent.click(button(PLAN));
    expect(
      await screen.findByText("You're offline. Nothing changed."),
    ).toBeDefined();
    expect(api).not.toHaveBeenCalled();
  });

  it("passes on the server's own words, and has some for a button that went", async () => {
    api.mockRejectedValueOnce(
      new ApiError(
        '400: {"error":"That day is over. Ask Coach again."}',
        ErrorCode.VALIDATION_ERROR,
        400,
      ),
    );
    renderComponent(row(SATURDAY));
    fireEvent.click(button(PLAN));
    await screen.findByText("That day is over. Ask Coach again.");
    api.mockRejectedValueOnce(
      new ApiError(
        '404: {"error":"Button not found"}',
        ErrorCode.NOT_FOUND,
        404,
      ),
    );
    fireEvent.click(button(PLAN));
    await screen.findByText("This button no longer works. Ask Coach again.");
  });
});

describe("the people counter", () => {
  const more = () =>
    fireEvent.click(screen.getByLabelText("More People eating"));
  const forPeople = (people: number) => ({
    needs: {
      ...CHILI.parts[1],
      people,
      rows: [
        { name: "beans", quantity: 2, unit: "can", state: "need" },
        { name: "tomatoes", quantity: 2, unit: "can", state: "need" },
        { name: "rice", quantity: 200, unit: "g", state: "need" },
      ],
    },
    groceries: { label: "Add 3 items to groceries" },
  });

  it("asks once it rests, for the last number, and says what to buy", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    api.mockResolvedValue(answer(forPeople(8)));
    renderComponent(row(CHILI));
    more();
    act(() => {
      vi.advanceTimersByTime(300);
    });
    more();
    expect(button("Add to groceries")).toBeDefined();
    act(() => {
      vi.advanceTimersByTime(600);
    });
    expect(
      await screen.findByRole("button", { name: "Add 3 items to groceries" }),
    ).toBeDefined();
    expect(posted(NEEDS)).toEqual([
      { messageId: lastMessage, blockIndex: 3, people: 8 },
    ]);
    expect(screen.getByLabelText("4 cans beans, need it")).toBeDefined();
    // Back at the card's own number, its own words; nothing to ask.
    fireEvent.click(screen.getByLabelText("Fewer People eating"));
    fireEvent.click(screen.getByLabelText("Fewer People eating"));
    expect(button("Add 2 items to groceries")).toBeDefined();
    expect(posted(NEEDS)).toHaveLength(1);
  });

  it("shows the amounts alone when that can't be read", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    api.mockRejectedValue(new ApiError("429: no", undefined, 429));
    renderComponent(row(CHILI));
    more();
    act(() => {
      vi.advanceTimersByTime(600);
    });
    await waitFor(() => expect(posted(NEEDS)).toHaveLength(1));
    expect(screen.getByLabelText("3 1/2 cans beans")).toBeDefined();
    expect(button("Add to groceries")).toBeDefined();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("asks again when the pantry changed", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { client, inChat } = chat();
    api.mockResolvedValueOnce(
      answer({
        ...forPeople(3),
        groceries: { label: "Nothing to buy", off: true },
      }),
    );
    api.mockResolvedValue(answer(forPeople(3)));
    renderComponent(inChat(CHILI));
    more();
    act(() => {
      vi.advanceTimersByTime(600);
    });
    await screen.findByRole("button", { name: "Nothing to buy" });
    // What every screen that changes the pantry does.
    await act(() => client.invalidateQueries({ queryKey: ["/api/pantry"] }));
    expect(
      await screen.findByRole("button", { name: "Add 3 items to groceries" }),
    ).toBeDefined();
  });

  it("asks nothing on an older card", () => {
    vi.useFakeTimers();
    renderComponent(row(CHILI, { onAction: undefined }));
    more();
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(api).not.toHaveBeenCalled();
  });
});

describe("a button that opens or asks", () => {
  const cardWith = (first: ComposedButton): ComposedCardBlock => ({
    ...CHILI,
    buttons: [first],
  });
  const recipe = { source: "mine" as const, id: 11 };

  it("opens and cooks a recipe the way other cards do", () => {
    renderComponent(row(CHILI));
    fireEvent.click(button("Open recipe"));
    expect(onAction).toHaveBeenLastCalledWith({
      type: "navigate",
      screen: "FeaturedRecipeDetail",
      params: { recipeId: 11, recipeType: "mealPlan" },
    });
  });

  it("cooks for the people on the counter", () => {
    renderComponent(
      row(
        cardWith({
          id: "main",
          action: "start_cooking",
          options: [{ label: "Start cooking", target: { recipe } }],
        }),
      ),
    );
    fireEvent.click(screen.getByLabelText("More People eating"));
    fireEvent.click(button("Start cooking"));
    expect(onAction).toHaveBeenLastCalledWith({
      type: "navigate",
      screen: "CookMode",
      params: {
        recipeId: 11,
        recipeType: "mealPlan",
        title: "Bean chili",
        servings: 7,
      },
    });
  });

  it("opens a row's recipe", () => {
    renderComponent(row(TONIGHT));
    fireEvent.click(button("Open, Bean chili"));
    expect(onAction).toHaveBeenLastCalledWith(
      expect.objectContaining({ screen: "FeaturedRecipeDetail" }),
    );
  });

  it("opens a view or a day over the chat, and gives the button to go back to", () => {
    const opens = { view: vi.fn(), day: vi.fn() };
    const block: ComposedCardBlock = {
      ...CHILI,
      buttons: [
        {
          id: "main",
          action: "open_view",
          options: [{ label: "Open your week", target: { view: "week" } }],
        },
        {
          id: "second",
          action: "open_day",
          options: [
            { label: "Open yesterday", target: { date: "2026-12-23" } },
          ],
        },
      ],
    };
    renderComponent(
      <ComposedOpenContext.Provider value={opens}>
        {row(block)}
      </ComposedOpenContext.Provider>,
    );
    fireEvent.click(button("Open your week"));
    expect(opens.view).toHaveBeenCalledWith("week", {
      current: expect.anything(),
    });
    fireEvent.click(button("Open yesterday"));
    expect(opens.day).toHaveBeenCalledWith("2026-12-23", {
      current: expect.anything(),
    });
  });

  it("asks the Coach once, and not while an answer is on its way", () => {
    const block = cardWith({
      id: "main",
      action: "ask_coach",
      options: [
        { label: "Ask for a swap", target: { message: "Swap the beans" } },
      ],
    });
    const { rerender } = renderComponent(row(block));
    fireEvent.click(button("Ask for a swap"));
    const key = `${lastMessage}-1:main:0`;
    expect(onQuickReply).toHaveBeenLastCalledWith("Swap the beans", key);
    const off = () =>
      button("Ask for a swap").getAttribute("aria-disabled") === "true";
    expect(off()).toBe(false);
    rerender(row(block, { replyInFlight: true }));
    expect(off()).toBe(true);
    rerender(row(block, { usedKeys: new Set([key]) }));
    expect(off()).toBe(true);
  });
});

describe("a saving button on a list's row", () => {
  const used: ComposedUsed = {
    ...PLANNED,
    buttonId: "row-1",
    receipt: "Logged eggs again",
  };
  const withRow = (buttons: ComposedButton[]): ComposedCardBlock => ({
    ...CHILI,
    parts: [
      {
        part: "list",
        rows: [
          {
            kind: "logged",
            name: "Eggs",
            loggedOn: "2026-12-23",
            mealType: "breakfast",
            calories: 180,
            protein: 12,
            button: {
              id: "row-1",
              action: "log_again",
              options: [{ label: "Log again", target: { logIds: [5] } }],
            },
          },
        ],
      },
    ],
    buttons,
  });

  it("shows its receipt under the row", async () => {
    api.mockResolvedValue(answer(used));
    renderComponent(row(withRow([])));
    fireEvent.click(button("Log again, Eggs"));
    expect(await screen.findByText("Logged eggs again")).toBeDefined();
    noButton("Log again, Eggs");
  });

  it("does not hold up the card's other button, before or after its answer", async () => {
    const card = withRow([CHILI.buttons[0]]);
    const added = { ...PLANNED, receipt: "Added 2 items to This week" };
    const sent = () =>
      posted(TAP).map((b) => composedTapSchema.parse(b).buttonId);
    for (const answered of [false, true]) {
      api.mockReset();
      resetButtonUses();
      let logged = (_: unknown) => {};
      api
        .mockReturnValueOnce(new Promise((resolve) => (logged = resolve)))
        .mockResolvedValueOnce(answer(added));
      const { unmount } = renderComponent(row(card));
      fireEvent.click(button("Log again, Eggs"));
      if (answered) await act(async () => logged(answer(used)));
      fireEvent.click(button("Add 2 items to groceries"));
      expect(sent()).toEqual(["row-1", "main"]);
      await act(async () => logged(answer(used)));
      expect(screen.getByText("Logged eggs again")).toBeDefined();
      expect(screen.getByText(added.receipt)).toBeDefined();
      unmount();
    }
  });
});
