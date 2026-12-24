// @vitest-environment jsdom
import React from "react";
import { act, fireEvent, screen } from "@testing-library/react";
import {
  AccessibilityInfo,
  BackHandler,
  type TextInputInstance,
} from "react-native";
import type { CoachSearchState } from "@/hooks/useCoachSearch";
import type { PastOutcome } from "@/hooks/useCoachPast";
import { renderComponent } from "../../../../test/utils/render-component";
import CoachSearch from "../CoachSearch";
import CoachSearchBar from "../CoachSearchBar";
import { FoundMark } from "../FoundMark";

const { recent } = vi.hoisted(() => ({
  recent: { list: [] as string[], saved: vi.fn() },
}));
vi.mock("@/lib/recent-chat-searches", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/recent-chat-searches")>()),
  readChatSearches: async () => recent.list,
  saveChatSearches: recent.saved,
}));

const state = (over: Partial<CoachSearchState>): CoachSearchState => ({
  typed: "",
  setTyped: vi.fn(),
  kind: null,
  setKind: vi.fn(),
  status: "idle",
  results: [],
  hasMore: false,
  more: "idle",
  loadMore: vi.fn(),
  retry: vi.fn(),
  at: null,
  setAt: vi.fn(),
  place: null,
  neighbour: vi.fn(async () => null),
  end: vi.fn(),
  ...over,
});
const found: Partial<CoachSearchState> = {
  typed: "salmon",
  status: "ready",
  results: [
    {
      messageId: 9,
      createdAt: "2026-12-24T18:00:00.000Z",
      role: "user",
      text: "Any salmon?",
      lines: [],
    },
    {
      messageId: 4,
      createdAt: "2026-12-10T18:00:00.000Z",
      role: "assistant",
      text: null,
      lines: [{ kind: "plans", text: "Lemon salmon" }],
    },
  ],
};
const handlers = {
  onOpen: vi.fn<(id: number) => Promise<PastOutcome>>(),
  onCancel: vi.fn(),
  onClose: vi.fn(),
};
const fieldRef = React.createRef<TextInputInstance>();
const panel = (search: CoachSearchState, active = true) => (
  <CoachSearch
    fieldRef={fieldRef}
    search={search}
    active={active}
    today="2026-12-24"
    tz="America/Edmonton"
    userId="41"
    {...handlers}
  />
);
const open = async (over: Partial<CoachSearchState> = {}) => {
  const search = state(over);
  const view = renderComponent(panel(search));
  await act(async () => {});
  return { search, ...view };
};
const say = vi.spyOn(AccessibilityInfo, "announceForAccessibility");

const settle = () => act(() => void vi.advanceTimersByTime(500));

afterEach(() => {
  vi.useRealTimers();
});
beforeEach(() => {
  vi.clearAllMocks();
  recent.list = [];
  handlers.onOpen.mockResolvedValue("opened");
});

describe("CoachSearch", () => {
  it("offers the last searches before anything is typed", async () => {
    recent.list = ["salmon", "grocery list"];
    const { search } = await open();
    expect(screen.getByText("Recent searches")).toBeTruthy();
    fireEvent.click(screen.getByLabelText("Search for grocery list"));
    expect(search.setTyped).toHaveBeenCalledWith("grocery list");
  });

  it.each([
    [
      "the words",
      () =>
        fireEvent.change(screen.getByLabelText("Search your chat"), {
          target: { value: "rice" },
        }),
    ],
    ["the kind", () => fireEvent.click(screen.getByText("Plans"))],
  ])("drops a result still opening when %s change", async (_, change) => {
    let first: (o: PastOutcome) => void = () => {};
    handlers.onOpen.mockReturnValueOnce(new Promise((r) => (first = r)));
    await open(found);
    fireEvent.click(screen.getByLabelText("You: Any salmon? Message"));
    expect(screen.getByText("Opening…")).toBeTruthy();
    change();
    expect(handlers.onCancel).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("Opening…")).toBeNull();
    // Another can be opened, and the first one's end leaves it alone.
    handlers.onOpen.mockReturnValueOnce(new Promise(() => {}));
    fireEvent.click(screen.getByLabelText("Lemon salmon. Plan"));
    expect(handlers.onOpen).toHaveBeenLastCalledWith(4);
    await act(async () => first("left"));
    expect(screen.getByText("Opening…")).toBeTruthy();
  });

  it("tells VoiceOver that a search failed", async () => {
    vi.useFakeTimers();
    await open({ typed: "salmon", status: "failed" });
    settle();
    expect(say).toHaveBeenCalledExactlyOnceWith(
      "The search didn't load. Check your connection and try again.",
    );
  });

  it("has no empty heading without any", async () => {
    await open();
    expect(screen.queryByText("Recent searches")).toBeNull();
    expect(screen.getByText(/You can also just ask in the chat/)).toBeTruthy();
  });

  it("shows results by day, with what they are and the words marked", async () => {
    await open(found);
    expect(screen.getByText("Today")).toBeTruthy();
    expect(screen.getByText("Thursday, December 10")).toBeTruthy();
    expect(screen.getByLabelText("You: Any salmon? Message")).toBeTruthy();
    expect(screen.getByLabelText("Lemon salmon. Plan")).toBeTruthy();
    expect(screen.getAllByText("salmon")).toHaveLength(2);
  });

  it("opens the chat at a result, and remembers the search", async () => {
    recent.list = ["rice"];
    await open(found);
    await act(async () => {
      fireEvent.click(screen.getByLabelText("Lemon salmon. Plan"));
    });
    expect(handlers.onOpen).toHaveBeenCalledWith(4);
    expect(recent.saved).toHaveBeenCalledWith("41", ["salmon", "rice"]);
  });

  it("says when a result doesn't open, and stays", async () => {
    handlers.onOpen.mockResolvedValue("failed");
    await open(found);
    await act(async () => {
      fireEvent.click(screen.getByLabelText("Lemon salmon. Plan"));
    });
    const words = "That didn't open. Check your connection and try again.";
    expect(screen.getByText(words)).toBeTruthy();
    expect(say).toHaveBeenCalledWith(words);
    expect(handlers.onClose).not.toHaveBeenCalled();
  });

  it("asks for one result at a time", async () => {
    let done: (o: PastOutcome) => void = () => {};
    handlers.onOpen.mockReturnValue(new Promise((r) => (done = r)));
    await open(found);
    fireEvent.click(screen.getByLabelText("Lemon salmon. Plan"));
    fireEvent.click(screen.getByLabelText("You: Any salmon? Message"));
    expect(handlers.onOpen).toHaveBeenCalledTimes(1);
    await act(async () => done("opened"));
  });

  it("filters by one kind, and by none again", async () => {
    const { search, rerender } = await open(found);
    fireEvent.click(screen.getByLabelText("Meals"));
    expect(search.setKind).toHaveBeenLastCalledWith("meals");
    rerender(panel({ ...search, kind: "meals" }));
    fireEvent.click(screen.getByLabelText("Meals"));
    expect(search.setKind).toHaveBeenLastCalledWith(null);
  });

  it("offers everything when a filter finds nothing", async () => {
    const { search, rerender } = await open({
      typed: "paella",
      status: "ready",
      kind: "meals",
    });
    expect(screen.getByText("Nothing for “paella” in Meals")).toBeTruthy();
    fireEvent.click(screen.getByLabelText("Search everything"));
    expect(search.setKind).toHaveBeenCalledWith(null);
    rerender(panel({ ...search, kind: null }));
    expect(screen.getByText("Nothing for “paella”")).toBeTruthy();
    expect(screen.queryByLabelText("Search everything")).toBeNull();
  });

  it("says when older results don't load", async () => {
    const { search, rerender } = await open({ ...found, hasMore: true });
    say.mockClear();
    rerender(panel({ ...search, more: "failed" }));
    expect(say).toHaveBeenCalledExactlyOnceWith("Older results didn't load.");
  });

  it("doesn't say so again when the search is opened later", async () => {
    await open({ ...found, hasMore: true, more: "failed" });
    expect(say).not.toHaveBeenCalledWith("Older results didn't load.");
  });

  it.each([
    [
      "the words",
      () =>
        fireEvent.change(screen.getByLabelText("Search your chat"), {
          target: { value: "rice" },
        }),
    ],
    ["the kind", () => fireEvent.click(screen.getByText("Plans"))],
  ])("forgets a result that didn't open when %s change", async (_, change) => {
    handlers.onOpen.mockResolvedValue("nothing");
    await open(found);
    await act(async () => {
      fireEvent.click(screen.getByLabelText("Lemon salmon. Plan"));
    });
    const words = "That message isn't there any more.";
    expect(screen.getByText(words)).toBeTruthy();
    change();
    expect(screen.queryByText(words)).toBeNull();
  });

  it("says when a search failed, and tries again", async () => {
    const { search } = await open({ typed: "salmon", status: "failed" });
    expect(screen.getByText("The search didn't load.")).toBeTruthy();
    fireEvent.click(screen.getByLabelText("Try again"));
    expect(search.retry).toHaveBeenCalled();
  });

  it("tells a screen reader how many it found, once per answer", async () => {
    vi.useFakeTimers();
    const { search, rerender } = await open(found);
    // Not over the field, which takes the focus as the search opens.
    expect(say).not.toHaveBeenCalled();
    settle();
    expect(say.mock.calls).toEqual([["2 results"]]);
    rerender(panel({ ...search, status: "loading", results: [] }));
    rerender(panel({ ...search, status: "ready", results: [] }));
    settle();
    expect(say).toHaveBeenLastCalledWith("Nothing found");
    rerender(panel({ ...search, hasMore: true }));
    settle();
    expect(say).toHaveBeenCalledTimes(2);
  });

  it("clears the words, and goes back with Android's button", async () => {
    let press: Parameters<typeof BackHandler.addEventListener>[1] | undefined;
    const back = vi
      .spyOn(BackHandler, "addEventListener")
      .mockImplementation((_e, fn) => {
        press = fn;
        return { remove: vi.fn() } as ReturnType<
          typeof BackHandler.addEventListener
        >;
      });
    const { search } = await open(found);
    fireEvent.click(screen.getByLabelText("Clear"));
    expect(search.setTyped).toHaveBeenCalledWith("");
    expect(press?.({} as Parameters<typeof press>[0])).toBe(true);
    expect(handlers.onClose).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByLabelText("Back to the chat"));
    expect(handlers.onClose).toHaveBeenCalledTimes(2);
    back.mockRestore();
  });

  it("drops a result still opening when it goes", async () => {
    handlers.onOpen.mockReturnValue(new Promise(() => {}));
    const { unmount } = await open(found);
    fireEvent.click(screen.getByLabelText("Lemon salmon. Plan"));
    unmount();
    expect(handlers.onCancel).toHaveBeenCalled();
  });
});

describe("FoundMark", () => {
  it("takes a screen reader to the message once, and says which it is", () => {
    vi.useFakeTimers();
    const info = AccessibilityInfo as { sendAccessibilityEvent?: unknown };
    const before = info.sendAccessibilityEvent;
    const event = vi.fn();
    info.sendAccessibilityEvent = event;
    const claim = vi.fn().mockReturnValueOnce(true).mockReturnValue(false);
    const mark = <FoundMark label="Lemon salmon, 2 of 5" claimFocus={claim} />;
    const { unmount } = renderComponent(mark);
    expect(screen.getByLabelText("Lemon salmon, 2 of 5")).toBeTruthy();
    vi.advanceTimersByTime(1000);
    expect(event).toHaveBeenCalledTimes(1);
    // Scrolled past and back.
    unmount();
    renderComponent(mark);
    vi.advanceTimersByTime(1000);
    expect(event).toHaveBeenCalledTimes(1);
    info.sendAccessibilityEvent = before;
    vi.useRealTimers();
  });
});

describe("CoachSearchBar", () => {
  const bar = (over: Partial<React.ComponentProps<typeof CoachSearchBar>>) => {
    const props = {
      typed: "salmon",
      count: "2 of 5",
      newer: true,
      older: true,
      busy: false,
      onStep: vi.fn(),
      onEnd: vi.fn(),
      ...over,
    };
    renderComponent(<CoachSearchBar {...props} />);
    return props;
  };
  it("steps to older and newer results, and ends", () => {
    const props = bar({});
    expect(screen.getByLabelText("salmon, 2 of 5")).toBeTruthy();
    fireEvent.click(screen.getByLabelText("Older result"));
    expect(props.onStep).toHaveBeenLastCalledWith("older");
    fireEvent.click(screen.getByLabelText("Newer result"));
    expect(props.onStep).toHaveBeenLastCalledWith("newer");
    fireEvent.click(screen.getByLabelText("End the search"));
    expect(props.onEnd).toHaveBeenCalled();
  });
  it("stops at both ends, and while a step loads", () => {
    const props = bar({ newer: false, older: false });
    fireEvent.click(screen.getByLabelText("Older result"));
    fireEvent.click(screen.getByLabelText("Newer result"));
    expect(props.onStep).not.toHaveBeenCalled();
  });
});
