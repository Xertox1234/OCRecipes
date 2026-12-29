// @vitest-environment jsdom
import type { ComponentProps } from "react";
import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import * as Clipboard from "expo-clipboard";
import { AccessibilityInfo } from "react-native";
import { renderComponent } from "../../../../test/utils/render-component";
import { reactProps } from "../../../../test/utils/react-props";
import { useContext } from "react";
import { CoachHomeReply } from "../CoachHomeReply";
import { ReplyRetryContext } from "../reply-retry-context";
import {
  resetWriteCardSessions,
  updateWriteCardSession,
} from "../blocks/write-cards/write-card-session";
import { STANDARD_SAFETY_MESSAGE } from "@shared/constants/coach-safety-messages";
import { CHAT_MESSAGE_REPORT_REASONS } from "@shared/constants/chat-message-report";
import {
  buttonKey,
  messageSent,
  resetButtonUses,
  tapped,
  updateUse,
} from "@/lib/composed-uses";
import { keepReply, resetKeptReplies } from "@/lib/kept-replies";
import { ShopWeekContext } from "../shop-week-context";
import type { WeekShopping } from "@/hooks/useShopForWeek";
import CommitmentCard from "../blocks/CommitmentCard";
import type { CoachBlock } from "@shared/schemas/coach-blocks";
import type { ComposedUsed } from "@shared/schemas/composed-card";
import type { WriteCardBlock } from "@shared/schemas/coach-write-cards";

const a11y = vi.hoisted(() => ({
  screenReaderEnabled: false,
  reducedMotion: true,
}));
vi.mock("@/hooks/useAccessibility", () => ({ useAccessibility: () => a11y }));
const { apiRequest, toastSuccess, toastError } = vi.hoisted(() => ({
  apiRequest: vi.fn(async (_m: string, _u: string, body?: object) => ({
    json: async () => body ?? {},
  })),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
}));
vi.mock("@/lib/query-client", () => ({ apiRequest }));
vi.mock("@/hooks/useHealthConsent", () => ({ useCoachNotesOff: () => false }));
vi.mock("@/context/ToastContext", () => ({
  useToast: () => ({ success: toastSuccess, error: toastError }),
}));
vi.mock("expo-clipboard", () => ({ setStringAsync: vi.fn(async () => true) }));

const message = {
  id: 4,
  conversationId: 7,
  role: "assistant" as const,
  content: "A **warm** bowl.",
  createdAt: "2026-12-26T12:00:00Z",
};
const onSpeak = vi.fn();
const onRetry = vi.fn();
const onOlderMenu = vi.fn();

const draw = (more: Partial<ComponentProps<typeof CoachHomeReply>> = {}) =>
  renderComponent(
    <CoachHomeReply
      message={message}
      text={message.content}
      blocks={[]}
      live
      newest
      recipeKept={false}
      onSpeak={onSpeak}
      isSpeaking={false}
      onRetry={onRetry}
      onOlderMenu={onOlderMenu}
      {...more}
    >
      {more.children ?? <p>cards</p>}
    </CoachHomeReply>,
  );
const row = () => screen.queryByTestId("reply-actions-4");
it("lets Android read what is in a reply, not the held area around it", () => {
  draw();
  // Pressable, it would be one stop that reads a card's loose text, such as
  // its ingredients, before the card's name. "no" leaves what is in it.
  expect(
    screen
      .getByTestId("reply-press-4")
      .getAttribute("data-important-for-accessibility"),
  ).toBe("no");
});
const button = (name: string) => screen.queryByRole("button", { name });
const more = () => fireEvent.click(button("More")!);
const items = () =>
  within(screen.getByTestId("reply-menu-4"))
    .getAllByRole("button")
    .map((b) => b.getAttribute("aria-label"));
const hold = () =>
  act(() =>
    (
      reactProps(screen.getByTestId("reply-press-4")) as {
        onLongPress?: () => void;
      }
    ).onLongPress?.(),
  );
/** Opens the menu if it is shut, and looks. */
const canRetry = () => {
  if (!screen.queryByTestId("reply-menu-4")) more();
  return button("Try again") !== null;
};
const card = (status: WriteCardBlock["status"]): CoachBlock => ({
  type: "write_card",
  kind: "allergy",
  cardId: "c1",
  status,
  payload: { allergen: "tree_nuts" },
});

beforeEach(() => {
  a11y.screenReaderEnabled = false;
  vi.clearAllMocks();
  apiRequest.mockImplementation(async (_m, _u, body) => ({
    json: async () => body ?? {},
  }));
  resetWriteCardSessions();
  resetButtonUses();
  resetKeptReplies();
});

describe("Try again on the reply's own card", () => {
  const recipe = { type: "recipe_card", recipe: {} } as unknown as CoachBlock;
  const mine = { type: "my_recipe", recipe: {} } as unknown as CoachBlock;
  const chips = { type: "quick_replies", options: [] } as CoachBlock;
  const checked = {
    type: "checked_trail",
    items: [],
  } as unknown as CoachBlock;
  const notes = { type: "memory_refs", ids: [3] } as unknown as CoachBlock;
  function Card() {
    const retry = useContext(ReplyRetryContext);
    return retry ? <button onClick={retry}>card retry</button> : null;
  }
  const offers = (more: Parameters<typeof draw>[0]) => {
    const view = draw({ ...more, children: <Card /> });
    const found = screen.queryByText("card retry") !== null;
    view.unmount();
    return found;
  };

  it("is there when a recipe is all it came with", () => {
    expect(offers({ blocks: [recipe] })).toBe(true);
    expect(offers({ blocks: [mine] })).toBe(true);
    expect(offers({ blocks: [checked, recipe, notes, chips] })).toBe(true);
  });

  it("isn't where it would take another card away", () => {
    expect(offers({ blocks: [recipe, recipe] })).toBe(false);
    expect(offers({ blocks: [recipe, card("live")] })).toBe(false);
    expect(offers({ blocks: [] })).toBe(false);
  });

  it("follows the menu's rule", () => {
    const blocks = [recipe];
    expect(offers({ blocks, live: false })).toBe(false);
    expect(offers({ blocks, onRetry: undefined })).toBe(false);
    keepReply(4);
    expect(offers({ blocks })).toBe(false);
  });
});

describe("CoachHomeReply", () => {
  it("has read aloud and three dots under the newest reply", () => {
    draw();
    const labels = [...row()!.querySelectorAll("button[aria-label]")].map((b) =>
      b.getAttribute("aria-label"),
    );
    expect(labels).toEqual(["Read aloud", "More"]);
  });

  it("the dots hold the rest", () => {
    draw();
    expect(button("Try again")).toBeNull();
    more();
    expect(items()).toEqual([
      "Helpful",
      "Not helpful",
      "Try again",
      "Copy",
      "Report",
    ]);
    fireEvent.click(button("Try again")!);
    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("reply-menu-4")).toBeNull();
  });

  it("tells the chat while an older reply's menu is open, and when it goes", () => {
    const { unmount } = draw({ live: false, newest: false });
    hold();
    expect(onOlderMenu.mock.calls).toEqual([[true]]);
    hold();
    expect(onOlderMenu.mock.calls).toEqual([[true], [false]]);
    hold();
    unmount();
    expect(onOlderMenu).toHaveBeenLastCalledWith(false);
    expect(onOlderMenu).toHaveBeenCalledTimes(4);
  });

  it("tells it from the dots too, with a screen reader", () => {
    a11y.screenReaderEnabled = true;
    draw({ live: false, newest: false });
    more();
    expect(onOlderMenu.mock.calls).toEqual([[true]]);
  });

  it("the newest reply's menu keeps the chat at its end", () => {
    draw();
    more();
    expect(onOlderMenu).not.toHaveBeenCalled();
  });

  it("keeps older replies clean until one is held", () => {
    draw({ live: false, newest: false, onRetry });
    expect(row()).toBeNull();
    hold();
    expect(items()).toEqual(["Helpful", "Not helpful", "Copy", "Report"]);
    expect(screen.getByLabelText("Read aloud")).toBeTruthy();
    hold();
    expect(row()).toBeNull();
    expect(button("Copy")).toBeNull();
  });

  it("keeps the row while a held reply is read, for its Stop", () => {
    draw({ live: false });
    hold();
    fireEvent.click(screen.getByLabelText("Read aloud"));
    expect(onSpeak).toHaveBeenCalledWith(4, message.content);
    expect(row()).toBeTruthy();
    expect(button("Copy")).toBeNull();
  });

  it("is small once it is no longer the newest", () => {
    const { unmount } = draw({ text: "Good choice. Add rice." });
    expect(screen.getByText("Good choice.")).toBeTruthy();
    unmount();
    draw({ text: "Good choice. Add rice.", newest: false });
    expect(screen.getByText("Good choice. Add rice.")).toBeTruthy();
  });

  it("ticks the chosen thumb where it was tapped, and takes it back", async () => {
    draw();
    more();
    expect(screen.queryByTestId("chosen-tick")).toBeNull();
    await act(async () => fireEvent.click(button("Helpful")!));
    expect(button("Helpful")!.getAttribute("aria-selected")).toBe("true");
    expect(button("Not helpful")!.getAttribute("aria-selected")).toBe("false");
    expect(screen.getAllByTestId("chosen-tick")).toHaveLength(1);
    await act(async () => fireEvent.click(button("Helpful")!));
    expect(apiRequest).toHaveBeenLastCalledWith(
      "DELETE",
      expect.stringContaining("/4/feedback"),
    );
    expect(screen.queryByTestId("chosen-tick")).toBeNull();
  });

  it("gives a screen reader's focus back to the dots when the menu goes", async () => {
    a11y.screenReaderEnabled = true;
    const focus = vi.fn();
    Object.assign(AccessibilityInfo, { sendAccessibilityEvent: focus });
    draw({ live: false });
    more();
    expect(focus).not.toHaveBeenCalled();
    await act(async () => fireEvent.click(button("Copy")!));
    expect(focus).toHaveBeenCalledTimes(1);
    expect(focus).toHaveBeenCalledWith(button("More"), "focus");
    Object.assign(AccessibilityInfo, { sendAccessibilityEvent: undefined });
  });

  it("takes the focus to the report's question, and back when it is cancelled", () => {
    a11y.screenReaderEnabled = true;
    const focus = vi.fn();
    Object.assign(AccessibilityInfo, { sendAccessibilityEvent: focus });
    draw();
    more();
    fireEvent.click(button("Report")!);
    expect(focus.mock.calls).toEqual([
      [screen.getByLabelText("What is wrong with this reply?"), "focus"],
    ]);
    fireEvent.click(button("Cancel")!);
    expect(focus).toHaveBeenCalledTimes(2);
    expect(focus).toHaveBeenLastCalledWith(button("More"), "focus");
    Object.assign(AccessibilityInfo, { sendAccessibilityEvent: undefined });
  });

  it("keeps a report being filled in when a newer reply comes", () => {
    const { rerender } = draw();
    more();
    fireEvent.click(button("Report")!);
    rerender(
      <CoachHomeReply
        onOlderMenu={onOlderMenu}
        message={message}
        text={message.content}
        blocks={[]}
        live={false}
        newest={false}
        recipeKept={false}
        isSpeaking={false}
      />,
    );
    expect(button(CHAT_MESSAGE_REPORT_REASONS[0].label)).toBeTruthy();
  });

  const older = (
    <CoachHomeReply
      onOlderMenu={onOlderMenu}
      message={message}
      text={message.content}
      blocks={[]}
      live={false}
      newest={false}
      recipeKept={false}
      isSpeaking={false}
    />
  );

  it("the dots still work under a report kept from when it was the newest", () => {
    const { rerender } = draw();
    more();
    fireEvent.click(button("Report")!);
    rerender(older);
    expect(onOlderMenu).not.toHaveBeenCalled();
    more();
    expect(items()).toContain("Copy");
    expect(onOlderMenu.mock.calls).toEqual([[true]]);
    more();
    expect(screen.queryByTestId("reply-menu-4")).toBeNull();
    fireEvent.click(button("Cancel")!);
    expect(onOlderMenu.mock.calls).toEqual([[true], [false]]);
  });

  it("holds the chat still while an older reply's report is filled in", async () => {
    draw({ live: false, newest: false });
    hold();
    fireEvent.click(button("Report")!);
    expect(onOlderMenu.mock.calls).toEqual([[true]]);
    await act(async () =>
      fireEvent.click(button(CHAT_MESSAGE_REPORT_REASONS[0].label)!),
    );
    expect(screen.getByText("Reported. Thank you.")).toBeTruthy();
    expect(onOlderMenu.mock.calls).toEqual([[true], [false]]);
  });

  it("holds it still while an older reply is asked why it didn't help", async () => {
    draw({ live: false, newest: false });
    hold();
    await act(async () => fireEvent.click(button("Not helpful")!));
    expect(screen.getByText("What went wrong? (optional)")).toBeTruthy();
    expect(onOlderMenu.mock.calls).toEqual([[true]]);
    fireEvent.click(button("Skip")!);
    expect(onOlderMenu.mock.calls).toEqual([[true], [false]]);
  });

  it("holds it still when a screen reader rates an older reply down", async () => {
    a11y.screenReaderEnabled = true;
    draw({ live: false, newest: false });
    const rate = (actionName: string) =>
      act(async () =>
        (
          reactProps(screen.getByLabelText("NutriCoach: A warm bowl.")) as {
            onAccessibilityAction: (e: object) => void;
          }
        ).onAccessibilityAction({ nativeEvent: { actionName } }),
      );
    await rate("rateUp");
    expect(onOlderMenu).not.toHaveBeenCalled();
    await rate("rateDown");
    expect(onOlderMenu.mock.calls).toEqual([[true]]);
    // Taken back: nothing opens.
    await rate("rateDown");
    expect(onOlderMenu.mock.calls).toEqual([[true], [false]]);
  });

  it("copies through the reply's own action with a screen reader", async () => {
    a11y.screenReaderEnabled = true;
    draw({ live: false });
    const reply = reactProps(
      screen.getByLabelText("NutriCoach: A warm bowl."),
    ) as {
      onAccessibilityAction: (e: object) => void;
    };
    await act(async () =>
      reply.onAccessibilityAction({ nativeEvent: { actionName: "speak" } }),
    );
    expect(Clipboard.setStringAsync).not.toHaveBeenCalled();
    await act(async () =>
      reply.onAccessibilityAction({ nativeEvent: { actionName: "copy" } }),
    );
    expect(Clipboard.setStringAsync).toHaveBeenCalledWith("A warm bowl.");
  });

  it("copies a method with its step numbers", async () => {
    draw({ live: false, text: "1. **Boil** the oats\n2. Add milk" });
    hold();
    await act(async () => fireEvent.click(button("Copy")!));
    expect(Clipboard.setStringAsync).toHaveBeenCalledWith(
      "1. Boil the oats\n2. Add milk",
    );
  });

  it("copies the words without their markup", async () => {
    draw({ live: false });
    hold();
    await act(async () => fireEvent.click(button("Copy")!));
    expect(Clipboard.setStringAsync).toHaveBeenCalledWith("A warm bowl.");
    expect(toastSuccess).toHaveBeenCalledWith("Copied");
    expect(button("Copy")).toBeNull();
  });

  it("says so when copying fails", async () => {
    vi.mocked(Clipboard.setStringAsync).mockRejectedValueOnce(new Error("no"));
    draw({ live: false });
    hold();
    await act(async () => fireEvent.click(button("Copy")!));
    expect(toastError).toHaveBeenCalled();
    expect(toastSuccess).not.toHaveBeenCalled();
  });

  it("asks why after Not helpful in the menu", async () => {
    draw({ live: false });
    hold();
    await act(async () => fireEvent.click(button("Not helpful")!));
    expect(screen.getByText("What went wrong? (optional)")).toBeTruthy();
    expect(row()).toBeTruthy();
  });

  it("opens the report reasons from the menu", () => {
    draw({ live: false });
    hold();
    fireEvent.click(button("Report")!);
    expect(button(CHAT_MESSAGE_REPORT_REASONS[0].label)).toBeTruthy();
  });

  it("shows the row on every reply with a screen reader, which can't hold", () => {
    a11y.screenReaderEnabled = true;
    draw({ live: false });
    expect(row()).toBeTruthy();
    hold();
    expect(button("Copy")).toBeNull();
    more();
    fireEvent.click(button("Report")!);
    expect(button(CHAT_MESSAGE_REPORT_REASONS[0].label)).toBeTruthy();
  });

  it("a card on its own can be reported, not read or copied", () => {
    draw({ text: "", live: false });
    hold();
    expect(items()).toEqual(["Helpful", "Not helpful", "Report"]);
    expect(screen.queryByLabelText("Read aloud")).toBeNull();
    expect(button("Copy")).toBeNull();
  });

  it("offers no thumbs on a fixed safety reply, but its report", () => {
    draw({
      message: { ...message, content: STANDARD_SAFETY_MESSAGE },
      text: STANDARD_SAFETY_MESSAGE,
      onRetry: undefined,
    });
    more();
    expect(items()).toEqual(["Copy", "Report"]);
  });

  it("keeps Try again while nothing of the reply was kept", () => {
    draw({ blocks: [card("live")] });
    expect(canRetry()).toBe(true);
  });

  it("takes Try again away once a card was saved, here or before", () => {
    const { unmount } = draw({ blocks: [card("saved")] });
    expect(canRetry()).toBe(false);
    unmount();
    draw({ blocks: [card("live")] });
    act(() =>
      updateWriteCardSession("c1", { status: "saved", actedOn: "live" }),
    );
    expect(canRetry()).toBe(false);
  });

  it("takes it away while a save runs or its end isn't known", () => {
    draw({ blocks: [card("live")] });
    act(() => updateWriteCardSession("c1", { busy: true }));
    expect(canRetry()).toBe(false);
    act(() => updateWriteCardSession("c1", { busy: false, unsure: "x" }));
    expect(canRetry()).toBe(false);
  });

  it("takes it away once its commitment was accepted", async () => {
    const notes = (confirmedAt: string | null) =>
      apiRequest.mockResolvedValue({
        json: async () => [
          {
            type: "commitment",
            status: "active",
            content: "Walk after dinner",
            confirmedAt,
          },
        ],
      });
    notes(null);
    const { unmount } = draw({ blocks: [commitment] });
    await waitFor(() => expect(canRetry()).toBe(true));
    unmount();
    notes("2026-12-26T12:00:00Z");
    draw({ blocks: [commitment] });
    await waitFor(() => expect(canRetry()).toBe(false));
  });

  const commitment: CoachBlock = {
    type: "commitment_card",
    title: "Walk after dinner",
    followUpText: "I'll check in on Friday",
    followUpDate: "2027-01-01",
  };

  it("takes it away while a commitment is being accepted", async () => {
    apiRequest.mockImplementation(async (method) => {
      if (method === "POST") await new Promise(() => {});
      return { json: async () => [] as object };
    });
    draw({
      blocks: [commitment],
      children: <CommitmentCard block={commitment} />,
    });
    await waitFor(() => expect(canRetry()).toBe(true));
    fireEvent.click(button("Accept commitment")!);
    await waitFor(() => expect(canRetry()).toBe(false));
  });

  it("waits with it until the notes are known", async () => {
    apiRequest.mockRejectedValue(new Error("offline"));
    draw({ blocks: [commitment] });
    await act(async () => {});
    expect(canRetry()).toBe(false);
  });

  it("takes it away once a meal was logged from its day log", () => {
    draw();
    act(() => void keepReply(99));
    expect(canRetry()).toBe(true);
    act(() => void keepReply(4));
    expect(canRetry()).toBe(false);
  });

  it("keeps it away after a composed card saved, whatever was sent since", () => {
    draw();
    const key = buttonKey({ messageId: 4, blockIndex: 0 }, "add_groceries", 0);
    act(() => {
      tapped(key, { used: { cardId: "u1" } as ComposedUsed });
      messageSent();
    });
    expect(canRetry()).toBe(false);
    // Undone: nothing of it is left.
    act(() => updateUse(key, { used: null }));
    expect(canRetry()).toBe(true);
  });

  it("asks for no notes where there is no commitment", () => {
    draw({ blocks: [card("live")] });
    expect(apiRequest).not.toHaveBeenCalled();
  });

  describe("a grocery list made from its week", () => {
    const week = { type: "week_plan", startDate: "2026-12-22" } as CoachBlock;
    const list = { id: 3, count: 12, meals: "", undone: false, opened: false };
    const drawWeek = (
      shopping: Partial<WeekShopping>,
      blocks: readonly CoachBlock[] = [week],
    ) =>
      renderComponent(
        <ShopWeekContext.Provider
          value={{
            list: null,
            making: false,
            undoing: false,
            shop: vi.fn(),
            open: vi.fn(),
            undo: vi.fn(),
            ...shopping,
          }}
        >
          <CoachHomeReply
            onOlderMenu={onOlderMenu}
            message={message}
            text={message.content}
            blocks={blocks}
            live
            newest
            recipeKept={false}
            isSpeaking={false}
            onRetry={onRetry}
          />
        </ShopWeekContext.Provider>,
      );

    it.each([
      ["being made", { making: true }],
      ["there", { list }],
      ["being undone", { list, undoing: true }],
    ])("takes Try again away while it is %s", (_when, shopping) => {
      drawWeek(shopping);
      expect(canRetry()).toBe(false);
    });

    it("leaves it before one is made, and once it is undone", () => {
      const { unmount } = drawWeek({});
      expect(canRetry()).toBe(true);
      unmount();
      drawWeek({ list: { ...list, undone: true } });
      expect(canRetry()).toBe(true);
    });

    it("leaves a reply without a week alone", () => {
      drawWeek({ list }, []);
      expect(canRetry()).toBe(true);
    });
  });

  it("takes it away once the recipe it made was saved", () => {
    draw({ recipeKept: true });
    expect(canRetry()).toBe(false);
  });
});

describe("a food the Coach logged by itself, taken out again", () => {
  const logged = (more: Partial<WriteCardBlock> = {}): CoachBlock => ({
    type: "write_card",
    kind: "food",
    cardId: "c1",
    status: "saved",
    loggedAtOnce: true,
    payload: {
      mealType: "lunch",
      day: "today",
      items: [
        {
          name: "Egg",
          unitLabel: "egg",
          count: 2,
          perUnit: { calories: 70, protein: 6, carbs: 1, fat: 5 },
          source: "estimate",
        },
      ],
    },
    ...more,
  });
  const words = () => screen.queryByText("Logged two eggs.");
  const reply = (block: CoachBlock, rest = {}) => (
    <CoachHomeReply
      message={message}
      text="Logged two eggs."
      blocks={[block]}
      live
      newest
      recipeKept={false}
      onSpeak={onSpeak}
      isSpeaking={false}
      onRetry={onRetry}
      onOlderMenu={onOlderMenu}
      {...rest}
    >
      <p>cards</p>
    </CoachHomeReply>
  );
  const undo = () =>
    act(() =>
      updateWriteCardSession("c1", {
        undone: true,
        status: "live",
        actedOn: "saved",
      }),
    );
  const addAgain = () => {
    act(() => updateWriteCardSession("c1", { undone: false }));
    // The card is open again, and nothing is logged yet.
    expect(words()).toBeNull();
    act(() =>
      updateWriteCardSession("c1", { status: "saved", actedOn: "live" }),
    );
  };

  it("loses its words at once, and keeps its card and Report", () => {
    renderComponent(reply(logged()));
    expect(words()).toBeTruthy();
    expect(screen.getByLabelText("Read aloud")).toBeTruthy();
    undo();
    expect(words()).toBeNull();
    expect(screen.getByText("cards")).toBeTruthy();
    expect(screen.queryByLabelText("Read aloud")).toBeNull();
    more();
    expect(items()).not.toContain("Copy");
    expect(items()).toContain("Report");
  });

  it("gets them back once it is added again, and loses them at a second undo", () => {
    const { rerender } = renderComponent(reply(logged()));
    undo();
    rerender(
      reply(
        logged({ loggedAtOnce: undefined, takenBack: true, status: "live" }),
      ),
    );
    expect(words()).toBeNull();
    addAgain();
    expect(words()).toBeTruthy();
    rerender(
      reply(
        logged({ loggedAtOnce: undefined, takenBack: false, status: "saved" }),
      ),
    );
    expect(words()).toBeTruthy();
    undo();
    expect(words()).toBeNull();
  });

  it.each(["live", "replaced", "expired"] as const)(
    "stays without them after a restart (%s)",
    (status) => {
      renderComponent(
        reply(logged({ loggedAtOnce: undefined, takenBack: true, status })),
      );
      expect(words()).toBeNull();
    },
  );

  it("keeps what the reply said about something else", () => {
    const dinner = "For dinner, try **lentil soup**.";
    renderComponent(
      reply(logged(), {
        text: `Logged two eggs.\n\nTap **Undo** if that's wrong.\n\n${dinner}`,
      }),
    );
    undo();
    expect(
      screen.getByLabelText("NutriCoach: For dinner, try lentil soup."),
    ).toBeTruthy();
    fireEvent.click(screen.getByLabelText("Read aloud"));
    expect(onSpeak).toHaveBeenCalledWith(4, dinner);
  });

  it("stops reading words that just went", () => {
    renderComponent(reply(logged(), { isSpeaking: true }));
    expect(onSpeak).not.toHaveBeenCalled();
    undo();
    // The same call as its stop button.
    expect(onSpeak).toHaveBeenCalledTimes(1);
    expect(onSpeak).toHaveBeenCalledWith(4, "Logged two eggs.");
  });

  it("a card that was saved with a tap keeps its words", () => {
    renderComponent(reply(logged({ loggedAtOnce: undefined })));
    undo();
    expect(words()).toBeTruthy();
  });
});
