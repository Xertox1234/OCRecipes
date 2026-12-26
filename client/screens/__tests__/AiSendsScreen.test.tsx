// @vitest-environment jsdom
import React from "react";
import { act, fireEvent, screen } from "@testing-library/react";

import type { AiSendEntry } from "@shared/schemas/ai-sends";
import { renderComponent } from "../../../test/utils/render-component";
import AiSendScreen from "../AiSendScreen";
import AiSendsScreen from "../AiSendsScreen";

const { coach, focus, log, navigate, openAt, params } = vi.hoisted(() => ({
  coach: { v2: true },
  openAt: vi.fn(),
  focus: vi.fn(),
  log: { value: {} as Record<string, unknown> },
  navigate: vi.fn(),
  params: { value: {} as Record<string, unknown> },
}));
vi.mock("@/hooks/useAiSends", () => ({ useAiSends: () => log.value }));
vi.mock("@/hooks/useCoachV2", () => ({
  useCoachV2: () => ({ enabled: coach.v2 }),
}));
vi.mock("@/navigation/openCoachConversation", () => ({
  openCoachAtMessage: openAt,
}));
vi.mock("@/hooks/useRefreshOnFocus", () => ({ useRefreshOnFocus: focus }));
vi.mock("@/lib/timezone", () => ({
  getDeviceTimezone: () => "America/Phoenix",
}));
vi.mock("@react-navigation/native", () => ({
  useNavigation: () => ({ navigate }),
  useRoute: () => ({ params: params.value }),
}));

const entry = (over: Partial<AiSendEntry> = {}): AiSendEntry => ({
  id: 1,
  occasion: "coach",
  sent: ["message", "goals"],
  lookedUp: ["groceries"],
  companies: ["OpenRouter", "Someone New"],
  messageId: null,
  createdAt: "2026-12-20T19:00:00.000Z",
  ...over,
});
const loadMore = vi.fn();
const retry = vi.fn();
const show = (over: Record<string, unknown> = {}) => {
  log.value = {
    status: "ready",
    sends: [entry()],
    hasMore: false,
    more: "idle",
    isOutdated: false,
    loadMore,
    retry,
    ...over,
  };
  renderComponent(<AiSendsScreen />);
};
const LEAD =
  "What OCRecipes sent to AI companies for you in the last 90 days. Your words and photos aren't copied here.";
const LOOKUPS = /Barcode and food lookups go to food databases/;

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  vi.setSystemTime(new Date("2026-12-25T19:00:00.000Z"));
});
afterEach(() => vi.useRealTimers());

describe("AiSendsScreen", () => {
  it("lists the entries by day and opens one", () => {
    show();
    expect(screen.getByText(LEAD)).toBeTruthy();
    expect(screen.getByText("Sunday, December 20")).toBeTruthy();
    fireEvent.click(
      screen.getByRole("button", {
        name: /^You asked the Coach\. 12:00\sPM\. Message, goals, grocery lists$/,
      }),
    );
    expect(navigate).toHaveBeenCalledWith("AiSend", { entry: entry() });
    expect(screen.getByText(LOOKUPS)).toBeTruthy();
  });

  it("moves Today on when midnight passes", () => {
    vi.setSystemTime(new Date("2026-12-20T19:30:00.000Z"));
    show();
    expect(screen.getByText("Today")).toBeTruthy();
    act(() => {
      vi.advanceTimersByTime(24 * 60 * 60 * 1000);
    });
    expect(screen.getByText("Yesterday")).toBeTruthy();
  });

  it("marks what the app sent by itself", () => {
    show({ sends: [entry({ occasion: "picture" }), entry({ id: 2 })] });
    expect(screen.getAllByText("Sent by the app")).toHaveLength(1);
  });

  it("says when nothing was sent, and still what isn't listed", () => {
    show({ sends: [] });
    expect(
      screen.getByText("Nothing has been sent since this log started"),
    ).toBeTruthy();
    expect(screen.getByText(LOOKUPS)).toBeTruthy();
  });

  it("while loading, doesn't say that nothing was sent", () => {
    show({ status: "loading", sends: [] });
    expect(screen.getByRole("progressbar")).toBeTruthy();
    expect(screen.queryByText(/Nothing has been sent/)).toBeNull();
  });

  it("says a read failed and tries again", () => {
    show({ status: "failed", sends: [] });
    expect(screen.getByText(/Couldn't load this list/)).toBeTruthy();
    expect(screen.queryByText(/Nothing has been sent/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(retry).toHaveBeenCalled();
  });

  it("reads again when the user comes back to it", () => {
    show();
    expect(focus).toHaveBeenCalledWith(retry);
  });

  it("says when what it shows may be old", () => {
    show({ isOutdated: true });
    expect(screen.getByText("You asked the Coach")).toBeTruthy();
    expect(screen.getByText(/Couldn't refresh this list/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(retry).toHaveBeenCalled();
  });

  it("never just stops when there is more", () => {
    show({ hasMore: true });
    fireEvent.click(screen.getByRole("button", { name: "Load older entries" }));
    expect(loadMore).toHaveBeenCalled();
  });

  it("says older entries failed, and keeps the ones it has", () => {
    show({ hasMore: true, more: "failed" });
    expect(screen.getByText("You asked the Coach")).toBeTruthy();
    expect(screen.getByText(/Couldn't load older entries/)).toBeTruthy();
    // The list goes on: its last line would be wrong here.
    expect(screen.queryByText(LOOKUPS)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(loadMore).toHaveBeenCalled();
  });
});

describe("AiSendScreen", () => {
  const open = (over: Partial<AiSendEntry> = {}) => {
    params.value = { entry: entry(over) };
    renderComponent(<AiSendScreen />);
  };

  it("says what was sent, what was looked up and who received it", () => {
    open();
    expect(screen.getByText("You asked the Coach")).toBeTruthy();
    expect(screen.getByText(/^Sunday, December 20, 12:00\sPM$/)).toBeTruthy();
    const headings = screen.getAllByRole("header").map((h) => h.textContent);
    expect(headings).toEqual(
      expect.arrayContaining([
        "What was sent",
        "What the Coach looked up",
        "Who received it",
      ]),
    );
    expect(screen.getByText("Your goals")).toBeTruthy();
    expect(screen.getByText("Your grocery lists")).toBeTruthy();
    expect(screen.getByText("Someone New")).toBeTruthy();
    expect(screen.queryByText("Sent by the app")).toBeNull();
  });

  it("leaves out the look-ups when there were none, and marks the app's own", () => {
    open({ occasion: "weekly_report", lookedUp: [] });
    expect(screen.queryByText("What the Coach looked up")).toBeNull();
    expect(screen.getByText("Sent by the app")).toBeTruthy();
  });
});

describe("Open this in the chat", () => {
  const open = (over: Partial<AiSendEntry>, v2 = true) => {
    coach.v2 = v2;
    params.value = { entry: entry(over) };
    renderComponent(<AiSendScreen />);
    return screen.queryByRole("button", { name: "Open this in the chat" });
  };

  it("goes to the message", () => {
    fireEvent.click(open({ messageId: 7 })!);
    expect(openAt).toHaveBeenCalledWith(7);
  });

  it.each([
    ["the message is gone", { messageId: null }, true],
    ["it was the recipe chat", { occasion: "recipe_chat", messageId: 7 }, true],
    ["the old Coach is on", { messageId: 7 }, false],
  ] as const)("isn't there when %s", (_why, over, v2) => {
    expect(open(over, v2)).toBeNull();
  });
});
