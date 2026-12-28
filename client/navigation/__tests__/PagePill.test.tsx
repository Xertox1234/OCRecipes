// @vitest-environment jsdom
import React from "react";
import { act, fireEvent, screen } from "@testing-library/react";
import { AccessibilityInfo, Dimensions } from "react-native";
import * as Haptics from "expo-haptics";
import { HeaderHeightContext } from "@react-navigation/elements";
import { SafeAreaInsetsContext } from "react-native-safe-area-context";

import { reactProps } from "../../../test/utils/react-props";
import { renderComponent } from "../../../test/utils/render-component";
import {
  clearJobs,
  getJobs,
  settleJob,
  startJob,
  type JobTarget,
} from "@/lib/jobs";
import { useKeyboardPush, useWindowTopInset } from "@/lib/page-place";
import { ContentWidthContext } from "@/hooks/useContentWidth";
import { setSheetOpen } from "@/lib/open-sheets";
import { SheetPill, WithPagePill } from "../PagePill";

const focus = vi.hoisted(() => ({ on: true }));
vi.mock("@react-navigation/native", async (original) => ({
  ...(await original<object>()),
  useIsFocused: () => focus.on,
}));
const openJob = vi.hoisted(() => vi.fn((..._args: unknown[]) => true));
vi.mock("../openJob", () => ({ openJob }));
/** The end of the row's last way out, to call when a test wants it. */
const row = vi.hoisted(() => ({ end: null as ((ok: boolean) => void) | null }));
vi.mock("@/components/kit", async (original) => ({
  ...(await original<object>()),
  kitAnimate: (
    to: number,
    _name: string,
    _reduced: boolean,
    done?: (ok: boolean) => void,
  ) => {
    row.end = done ?? null;
    return to;
  },
}));

/** What the page in it is told about where it is. */
const seen = { top: -1, header: -1, windowTop: -1, push: -1 };
function Place({ tell }: { tell: (told: typeof seen) => void }) {
  tell({
    top: React.useContext(SafeAreaInsetsContext)?.top ?? -1,
    header: React.useContext(HeaderHeightContext) ?? -1,
    windowTop: useWindowTopInset(),
    push: useKeyboardPush(),
  });
  return null;
}
const placed = (card: boolean, header: number) => (
  <SafeAreaInsetsContext.Provider
    value={{ top: 47, bottom: 34, left: 0, right: 0 }}
  >
    <HeaderHeightContext.Provider value={header}>
      <WithPagePill card={card}>
        <Place tell={(told) => Object.assign(seen, told)} />
      </WithPagePill>
    </HeaderHeightContext.Provider>
  </SafeAreaInsetsContext.Provider>
);

const page = (
  <WithPagePill card={false}>
    <span>The page</span>
  </WithPagePill>
);
const start = () => {
  let id = "";
  act(() => void (id = startJob({ kind: "recipe", words: "Making it" })));
  return id;
};
const end = (id: string, target?: JobTarget, words = "It is ready") =>
  act(() => settleJob(id, { state: "ready", words, target }));
const recipe = { kind: "recipe", recipeId: 7 } as const;

describe("the pill on a page", () => {
  const buzz = vi.spyOn(Haptics, "notificationAsync");
  const say = vi.spyOn(AccessibilityInfo, "announceForAccessibility");

  beforeEach(() => {
    vi.useFakeTimers();
    focus.on = true;
    openJob.mockReset().mockReturnValue(true);
    act(() => clearJobs());
    buzz.mockClear();
    say.mockClear();
  });
  afterEach(() => {
    // Whatever is still to be said, or it is never said in the next test.
    act(() => void vi.runAllTimers());
    vi.useRealTimers();
  });

  it("says what is being done, then that it is ready, felt and spoken once", () => {
    renderComponent(page);
    screen.getByText("The page");
    const id = start();
    screen.getByText("Making it");
    expect(buzz).not.toHaveBeenCalled();
    end(id, recipe);
    act(() => void vi.runAllTimers());
    screen.getByText("It is ready");
    expect(buzz).toHaveBeenCalledExactlyOnceWith("success");
    expect(say).toHaveBeenCalledExactlyOnceWith("It is ready. Open available.");
  });

  it("is there on a page opened while something is being made", () => {
    start();
    renderComponent(page);
    screen.getByText("Making it");
    screen.getByText("The page");
  });

  it("is told of two at once, not again when the first is opened", () => {
    renderComponent(page);
    const [a, b] = [start(), start()];
    act(() => {
      settleJob(a, { state: "ready", words: "One", target: recipe });
      settleJob(b, { state: "ready", words: "Two", target: recipe });
    });
    act(() => void vi.runAllTimers());
    fireEvent.click(screen.getByRole("button", { name: "Two, and 1 more" }));
    act(() => void vi.runAllTimers());
    screen.getByRole("button", { name: "One" });
    expect(buzz).toHaveBeenCalledOnce();
    expect(say).toHaveBeenCalledExactlyOnceWith(
      "One. Open available. Two. Open available.",
    );
  });

  it("opens the result and goes", () => {
    renderComponent(page);
    end(start(), recipe);
    fireEvent.click(screen.getByRole("button", { name: "It is ready" }));
    expect(openJob).toHaveBeenCalledExactlyOnceWith(expect.anything(), recipe);
    // On its way out: no longer there for a finger or a screen reader.
    expect(getJobs()).toEqual([]);
    expect(screen.queryByRole("button")).toBeNull();
    screen.getByText("The page");
  });

  it("stays when the result couldn't be opened yet", () => {
    openJob.mockReturnValue(false);
    renderComponent(page);
    end(start(), recipe);
    fireEvent.click(screen.getByRole("button", { name: "It is ready" }));
    expect(getJobs()).toHaveLength(1);
  });

  it("keeps still on a page that is no longer in front, and tells it nothing", () => {
    const { rerender } = renderComponent(page);
    const id = start();
    focus.on = false;
    rerender(React.cloneElement(page));
    end(id, recipe);
    act(() => void vi.runAllTimers());
    screen.getByText("Making it");
    expect(buzz).not.toHaveBeenCalled();
    focus.on = true;
    rerender(React.cloneElement(page));
    screen.getByText("It is ready");
    expect(buzz).toHaveBeenCalledOnce();
  });

  it("is only in the sheet while one is open, and a tap closes the sheet first", () => {
    const order: string[] = [];
    openJob.mockImplementation(() => order.push("open") > 0);
    const { rerender } = renderComponent(page);
    end(start(), recipe);
    rerender(
      <>
        {page}
        <SheetPill onLeave={() => order.push("close")} />
      </>,
    );
    fireEvent.click(screen.getByRole("button", { name: "It is ready" }));
    expect(order).toEqual(["close", "open"]);
  });

  it("doesn't start the page again when it comes and goes", () => {
    const started = vi.fn();
    const Page = () => {
      React.useEffect(() => started(), []);
      return null;
    };
    renderComponent(
      <WithPagePill card={false}>
        <Page />
      </WithPagePill>,
    );
    const id = start();
    end(id, recipe);
    act(() => clearJobs());
    expect(started).toHaveBeenCalledOnce();
  });

  it("tells the page nothing is above it, and what is measured in the window where it is", () => {
    renderComponent(placed(false, 91));
    expect(seen).toEqual({ top: 47, header: 91, windowTop: 47, push: 0 });
    start();
    // The header's height moved from the page's own sum to the push.
    expect(seen).toEqual({ top: 0, header: 0, windowTop: 47, push: 91 });
  });

  it("moves the page by the pill's own height too, once that is known", () => {
    renderComponent(placed(false, 91));
    start();
    let el: HTMLElement | null = screen.getByText("Making it");
    while (el && !reactProps(el).onLayout) el = el.parentElement;
    const onLayout = reactProps(el!).onLayout as (e: object) => void;
    act(() => onLayout({ nativeEvent: { layout: { height: 56 } } }));
    expect(seen.push).toBe(91 + 56);
  });

  it("opens one still running, and keeps it", () => {
    renderComponent(page);
    const target = { kind: "reply", conversationId: 5 } as const;
    act(() => void startJob({ kind: "reply", words: "Answering", target }));
    fireEvent.click(screen.getByRole("button", { name: "Answering" }));
    expect(openJob).toHaveBeenCalledExactlyOnceWith(expect.anything(), target);
    expect(getJobs()).toHaveLength(1);
  });

  it("stays when the last one's way out ends only after it came", () => {
    renderComponent(page);
    start();
    act(() => clearJobs());
    const lastOneGone = row.end;
    start();
    act(() => lastOneGone?.(true));
    screen.getByText("Making it");
  });

  it("clips a page above, not what runs to the window's sides on a tablet", () => {
    const { width } = Dimensions.get("window");
    renderComponent(
      <ContentWidthContext.Provider value={width - 100}>
        {page}
      </ContentWidthContext.Provider>,
    );
    const clip = screen.getByText("The page").parentElement?.parentElement;
    expect(clip?.style).toMatchObject({
      overflow: "hidden",
      marginLeft: "-50px",
      marginRight: "-50px",
      paddingLeft: "50px",
      paddingRight: "50px",
    });
  });

  it("starts at the top of a card, which is itself below the status bar", () => {
    renderComponent(placed(true, 0));
    start();
    // 47 and the gap above a card: only the window counts those.
    expect(seen).toEqual({ top: 0, header: 0, windowTop: 47, push: 57 });
  });

  it("feels like an error when it failed, and offers nothing to open", () => {
    renderComponent(page);
    const id = start();
    act(() => settleJob(id, { state: "failed", words: "It didn't work" }));
    act(() => void vi.runAllTimers());
    expect(buzz).toHaveBeenCalledExactlyOnceWith("error");
    expect(say).toHaveBeenCalledExactlyOnceWith("It didn't work");
  });

  it("is out of a screen reader's reach behind an open sheet, in its place", () => {
    renderComponent(page);
    end(start(), recipe);
    const sheet = {};
    act(() => setSheetOpen(sheet, true));
    screen.getByText("It is ready");
    expect(screen.queryByRole("button")).toBeNull();
    act(() => setSheetOpen(sheet, false));
    screen.getByRole("button", { name: "It is ready" });
  });
});
