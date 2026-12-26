// @vitest-environment jsdom
import type { ComponentProps } from "react";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import * as Clipboard from "expo-clipboard";
import { renderComponent } from "../../../../test/utils/render-component";
import { reactProps } from "../../../../test/utils/react-props";
import { CoachHomeReply } from "../CoachHomeReply";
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

const draw = (more: Partial<ComponentProps<typeof CoachHomeReply>> = {}) =>
  renderComponent(
    <CoachHomeReply
      message={message}
      text={message.content}
      blocks={[]}
      live
      recipeKept={false}
      onSpeak={onSpeak}
      isSpeaking={false}
      onRetry={onRetry}
      {...more}
    >
      {more.children ?? <p>cards</p>}
    </CoachHomeReply>,
  );
const row = () => screen.queryByTestId("reply-actions-4");
const button = (name: string) => screen.queryByRole("button", { name });
const hold = () =>
  act(() =>
    (
      reactProps(screen.getByTestId("reply-press-4")) as {
        onLongPress?: () => void;
      }
    ).onLongPress?.(),
  );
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

describe("CoachHomeReply", () => {
  it("has its buttons under the newest reply, in the drawn order", () => {
    draw();
    const labels = [...row()!.querySelectorAll("[aria-label]")].map((b) =>
      b.getAttribute("aria-label"),
    );
    expect(labels).toEqual([
      "Helpful",
      "Not helpful",
      "Read aloud",
      "Try again",
      "Report this reply",
    ]);
    fireEvent.click(button("Try again")!);
    expect(onRetry).toHaveBeenCalled();
  });

  it("keeps older replies clean until one is held", () => {
    draw({ live: false, onRetry: undefined });
    expect(row()).toBeNull();
    hold();
    for (const name of [
      "Helpful",
      "Not helpful",
      "Read aloud",
      "Copy",
      "Report",
    ]) {
      expect(button(name)).toBeTruthy();
    }
    expect(button("Try again")).toBeNull();
    hold();
    expect(button("Copy")).toBeNull();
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
  });

  it("a card on its own can be reported, not read or copied", () => {
    draw({ text: "", live: false });
    hold();
    expect(button("Report")).toBeTruthy();
    expect(button("Read aloud")).toBeNull();
    expect(button("Copy")).toBeNull();
  });

  it("offers only reading and reporting on a fixed safety reply", () => {
    draw({
      message: { ...message, content: STANDARD_SAFETY_MESSAGE },
      text: STANDARD_SAFETY_MESSAGE,
      onRetry: undefined,
    });
    expect(button("Helpful")).toBeNull();
    expect(button("Try again")).toBeNull();
    expect(button("Report this reply")).toBeTruthy();
  });

  it("keeps Try again while nothing of the reply was kept", () => {
    draw({ blocks: [card("live")] });
    expect(button("Try again")).toBeTruthy();
  });

  it("takes Try again away once a card was saved, here or before", () => {
    const { unmount } = draw({ blocks: [card("saved")] });
    expect(button("Try again")).toBeNull();
    unmount();
    draw({ blocks: [card("live")] });
    act(() =>
      updateWriteCardSession("c1", { status: "saved", actedOn: "live" }),
    );
    expect(button("Try again")).toBeNull();
  });

  it("takes it away while a save runs or its end isn't known", () => {
    draw({ blocks: [card("live")] });
    act(() => updateWriteCardSession("c1", { busy: true }));
    expect(button("Try again")).toBeNull();
    act(() => updateWriteCardSession("c1", { busy: false, unsure: "x" }));
    expect(button("Try again")).toBeNull();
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
    await waitFor(() => expect(button("Try again")).toBeTruthy());
    unmount();
    notes("2026-12-26T12:00:00Z");
    draw({ blocks: [commitment] });
    await waitFor(() => expect(button("Try again")).toBeNull());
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
    await waitFor(() => expect(button("Try again")).toBeTruthy());
    fireEvent.click(button("Accept commitment")!);
    await waitFor(() => expect(button("Try again")).toBeNull());
  });

  it("waits with it until the notes are known", async () => {
    apiRequest.mockRejectedValue(new Error("offline"));
    draw({ blocks: [commitment] });
    await act(async () => {});
    expect(button("Try again")).toBeNull();
  });

  it("takes it away once a meal was logged from its day log", () => {
    draw();
    act(() => keepReply(99));
    expect(button("Try again")).toBeTruthy();
    act(() => keepReply(4));
    expect(button("Try again")).toBeNull();
  });

  it("keeps it away after a composed card saved, whatever was sent since", () => {
    draw();
    const key = buttonKey({ messageId: 4, blockIndex: 0 }, "add_groceries", 0);
    act(() => {
      tapped(key, { used: { cardId: "u1" } as ComposedUsed });
      messageSent();
    });
    expect(button("Try again")).toBeNull();
    // Undone: nothing of it is left.
    act(() => updateUse(key, { used: null }));
    expect(button("Try again")).toBeTruthy();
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
            message={message}
            text={message.content}
            blocks={blocks}
            live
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
      expect(button("Try again")).toBeNull();
    });

    it("leaves it before one is made, and once it is undone", () => {
      const { unmount } = drawWeek({});
      expect(button("Try again")).toBeTruthy();
      unmount();
      drawWeek({ list: { ...list, undone: true } });
      expect(button("Try again")).toBeTruthy();
    });

    it("leaves a reply without a week alone", () => {
      drawWeek({ list }, []);
      expect(button("Try again")).toBeTruthy();
    });
  });

  it("takes it away once the recipe it made was saved", () => {
    draw({ recipeKept: true });
    expect(button("Try again")).toBeNull();
  });
});
