// @vitest-environment jsdom
import React from "react";
import { act, fireEvent, screen } from "@testing-library/react";
import { AccessibilityInfo } from "react-native";
import * as Haptics from "expo-haptics";
import { HeaderHeightContext } from "@react-navigation/elements";
import { SafeAreaInsetsContext } from "react-native-safe-area-context";

import { renderComponent } from "../../../test/utils/render-component";
import {
  clearJobs,
  getJobs,
  settleJob,
  startJob,
  type JobTarget,
} from "@/lib/jobs";
import { useKeyboardPush, useWindowTopInset } from "@/lib/page-place";
import { SheetPill, WithPagePill } from "../PagePill";

const focus = vi.hoisted(() => ({ on: true }));
vi.mock("@react-navigation/native", async (original) => ({
  ...(await original<object>()),
  useIsFocused: () => focus.on,
}));
const openJob = vi.hoisted(() => vi.fn((..._args: unknown[]) => true));
vi.mock("../openJob", () => ({ openJob }));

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
  afterEach(() => vi.useRealTimers());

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
    expect(say).toHaveBeenCalledExactlyOnceWith("It is ready");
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
    expect(say).toHaveBeenCalledExactlyOnceWith("One Two");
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
    const seen = { top: -1, header: -1, windowTop: -1, push: -1 };
    const Page = () => {
      seen.top = React.useContext(SafeAreaInsetsContext)?.top ?? -1;
      seen.header = React.useContext(HeaderHeightContext) ?? -1;
      seen.windowTop = useWindowTopInset();
      seen.push = useKeyboardPush();
      return null;
    };
    renderComponent(
      <SafeAreaInsetsContext.Provider
        value={{ top: 47, bottom: 34, left: 0, right: 0 }}
      >
        <HeaderHeightContext.Provider value={91}>
          <WithPagePill card={false}>
            <Page />
          </WithPagePill>
        </HeaderHeightContext.Provider>
      </SafeAreaInsetsContext.Provider>,
    );
    expect(seen).toEqual({ top: 47, header: 91, windowTop: 47, push: 0 });
    start();
    // The header's height moved from the page's own sum to the push.
    expect(seen).toEqual({ top: 0, header: 0, windowTop: 47, push: 91 });
  });
});
