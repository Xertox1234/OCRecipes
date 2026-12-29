// @vitest-environment jsdom
import React from "react";
import type { ViewInstance } from "react-native";
import { act, screen } from "@testing-library/react";
import { renderComponent } from "../../../../test/utils/render-component";
import { TimelineList, type TimelineListHandle } from "../TimelineList";
import type { TimelineRow } from "../timeline-utils";

// A plain stand-in for the list: renders every row in order.
const listProps = vi.hoisted(() => ({
  current: {} as Record<string, unknown>,
}));
/** A row the list still draws, though it is not among its rows any more. */
const held = vi.hoisted(() => ({ row: null as React.ReactNode }));
/** The phone's list: what is laid out in it, and where it is scrolled to. */
const phone = vi.hoisted(() => ({
  scrollTop: 0,
  scrollHeight: 0,
  clientHeight: 500,
  scrolls: [] as number[],
}));
type Box = { pageY: number; height: number };
type Laid = { box: () => Box | null };
vi.mock("react-native-reanimated", async (importOriginal) => {
  const { useEffect, useState } = await import("react");
  return {
    ...(await importOriginal<typeof import("react-native-reanimated")>()),
    // As on the phone: called with a view it points at it, called with
    // nothing it hands it over.
    useAnimatedRef: () =>
      useState(() => {
        let at: Laid | null = null;
        return (next?: Laid) => (next ? (at = next) : at);
      })[0],
    measure: (ref: () => Laid | null) => ref()?.box() ?? null,
    scrollTo: (_ref: unknown, _x: number, y: number) => {
      phone.scrolls.push(y);
      phone.scrollTop = y;
    },
    useFrameCallback: (look: () => void) => {
      const [callback] = useState(() => {
        let timer: number | null = null;
        const run = () => {
          timer = -1;
          callback.look();
          // It may have been switched off in there.
          if (timer !== null) timer = requestAnimationFrame(run);
        };
        return {
          look,
          setActive: (active: boolean) => {
            if (timer !== null) cancelAnimationFrame(timer);
            timer = active ? requestAnimationFrame(run) : null;
          },
        };
      });
      useEffect(() => {
        callback.look = look;
      });
      return callback;
    },
  };
});
vi.mock("@legendapp/list/react-native", () => ({
  LegendList: (props: {
    ref?: React.Ref<object>;
    data: TimelineRow[];
    renderItem: (i: { item: TimelineRow; index: number }) => React.ReactNode;
  }) => {
    listProps.current = props;
    React.useImperativeHandle(props.ref, () => ({
      getNativeScrollRef: () => ({
        box: () => ({ pageY: 100, height: phone.clientHeight }),
        getBoundingClientRect: () => ({ top: 100 }),
        getInnerViewRef: () => ({
          box: () => ({
            pageY: 100 - phone.scrollTop,
            height: phone.scrollHeight,
          }),
        }),
      }),
      scrollToEnd: vi.fn(),
    }));
    return (
      <div>
        {props.data.map((item, index) => (
          <div key={item.key}>{props.renderItem({ item, index })}</div>
        ))}
        {held.row}
      </div>
    );
  },
}));

const rows: TimelineRow[] = [
  { kind: "day", key: "day-2026-12-15", day: "2026-12-15", label: "Yesterday" },
  {
    kind: "message",
    key: "msg-1",
    day: "2026-12-15",
    message: {
      id: 1,
      conversationId: 7,
      role: "user",
      content: "hello",
      createdAt: "x",
    },
  },
];

describe("TimelineList", () => {
  it("draws day dividers as headers and messages through the screen", () => {
    renderComponent(
      <TimelineList
        rows={rows}
        renderMessage={(row) => <span>{`message ${row.message.content}`}</span>}
        footer={<span>live exchange</span>}
        onLoadOlder={vi.fn()}
        onAwayFromEndChange={vi.fn()}
        onTopDayChange={vi.fn()}
      />,
    );
    expect(screen.getByText("Yesterday")).toBeTruthy();
    expect(screen.getByText("message hello")).toBeTruthy();
    expect(screen.getByText("live exchange")).toBeTruthy();
  });

  it("stops following the end while told to stay", () => {
    const list = (stay: boolean) => (
      <TimelineList
        rows={rows}
        renderMessage={() => null}
        stay={stay}
        onLoadOlder={vi.fn()}
        onAwayFromEndChange={vi.fn()}
        onTopDayChange={vi.fn()}
      />
    );
    const { rerender } = renderComponent(list(true));
    expect(listProps.current.maintainScrollAtEnd).toBe(false);
    rerender(list(false));
    expect(listProps.current.maintainScrollAtEnd).toBe(true);
  });

  it("draws what was done under a day, and says it with the day", () => {
    const list = (dayLines: Record<string, string>) => (
      <TimelineList
        rows={rows}
        renderMessage={() => null}
        dayLines={dayLines}
        onLoadOlder={vi.fn()}
        onAwayFromEndChange={vi.fn()}
        onTopDayChange={vi.fn()}
      />
    );
    const view = renderComponent(list({ "2026-12-14": "1 meal logged" }));
    expect(screen.getByLabelText("Yesterday")).toBeTruthy();
    view.rerender(list({ "2026-12-15": "2 meals logged" }));
    expect(screen.getByText("2 meals logged")).toBeTruthy();
    expect(screen.getByLabelText("Yesterday. 2 meals logged")).toBeTruthy();
  });

  it("doesn't count a row that only touches the edge as on screen", () => {
    renderComponent(
      <TimelineList
        rows={rows}
        renderMessage={() => null}
        onLoadOlder={vi.fn()}
        onAwayFromEndChange={vi.fn()}
        onTopDayChange={vi.fn()}
      />,
    );
    // The list's own 0 does: the row above a day opened at the top would
    // name the day before.
    expect(listProps.current.viewabilityConfig).toEqual({
      viewAreaCoveragePercentThreshold: 1,
    });
  });

  it("says the Coach is AI in plain, readable text", () => {
    const renderMessage = vi.fn(() => null);
    renderComponent(
      <TimelineList
        rows={[{ kind: "notice", key: "ai-after-start", day: "2026-12-15" }]}
        renderMessage={renderMessage}
        onLoadOlder={vi.fn()}
        onAwayFromEndChange={vi.fn()}
        onTopDayChange={vi.fn()}
      />,
    );
    expect(screen.getByText("Your Coach is AI, not a person.")).toBeTruthy();
    expect(renderMessage).not.toHaveBeenCalled();
  });

  it("is a bottom-aligned chat list that pages older messages from the top", () => {
    const onLoadOlder = vi.fn();
    const ctx = { liveReplyId: 1 };
    renderComponent(
      <TimelineList
        rows={rows}
        renderMessage={() => null}
        onLoadOlder={onLoadOlder}
        onAwayFromEndChange={vi.fn()}
        onTopDayChange={vi.fn()}
        extraData={ctx}
      />,
    );
    expect(listProps.current).toMatchObject({
      // Rows redraw when the screen's row context changes (newest reply).
      extraData: ctx,
      alignItemsAtEnd: true,
      maintainScrollAtEnd: true,
      initialScrollAtEnd: true,
      onStartReached: onLoadOlder,
    });
  });

  describe("the exchange on its way", () => {
    const answered: TimelineRow[] = [
      ...rows,
      {
        kind: "message",
        key: "msg-2",
        day: "2026-12-15",
        message: {
          id: 2,
          conversationId: 7,
          role: "assistant",
          content: "hi",
          createdAt: "x",
        },
      },
    ];
    const at = (
      footer: React.ReactElement | null,
      given = rows,
      landedId: number | null = null,
    ) => (
      <TimelineList
        rows={given}
        renderMessage={(row) => <span>{row.message.content}</span>}
        footer={footer}
        landedId={landedId}
        onLoadOlder={vi.fn()}
        onAwayFromEndChange={vi.fn()}
        onTopDayChange={vi.fn()}
      />
    );
    const keys = () =>
      (listProps.current.data as { key: string }[]).map((r) => r.key);

    it("is the list's own last row, on the newest day, and stays drawn", () => {
      renderComponent(at(<span>on its way</span>));
      expect(keys()).toEqual(["day-2026-12-15", "msg-1", "live-0"]);
      expect(listProps.current.data).toMatchObject([
        {},
        {},
        { kind: "live", day: "2026-12-15" },
      ]);
      // Scrolled away, it would start over when it comes back.
      expect(listProps.current.alwaysRender).toEqual({ bottom: 1 });
    });

    it("gives its place in the list to the saved reply, which keeps it", () => {
      const { rerender } = renderComponent(at(<span>on its way</span>));
      rerender(at(null, answered, 2));
      expect(keys()).toEqual(["day-2026-12-15", "msg-1", "live-0"]);
      expect(screen.getByText("hi")).toBeDefined();
      expect(screen.queryByText("on its way")).toBeNull();
      rerender(at(null, answered, null));
      expect(keys()).toEqual(["day-2026-12-15", "msg-1", "live-0"]);
      // The next exchange has a place of its own.
      rerender(at(<span>the next</span>, answered, null));
      expect(keys()).toEqual(["day-2026-12-15", "msg-1", "live-0", "live-1"]);
    });

    it("has the list guess a question's height from questions alone", () => {
      renderComponent(at(null, answered));
      const typeOf = listProps.current.getItemType as (r: unknown) => string;
      expect(answered.map(typeOf)).toEqual(["day", "user", "assistant"]);
    });

    it("is drawn as it was until the list has let its row go", () => {
      const { rerender } = renderComponent(at(<span>on its way</span>));
      const { renderItem, data } = listProps.current as {
        renderItem: (i: { item: unknown }) => React.ReactElement;
        data: unknown[];
      };
      // The list draws its rows a step after the screen has changed them.
      held.row = renderItem({ item: data[2] });
      rerender(at(<span>on its way</span>));
      expect(screen.getAllByText("on its way")).toHaveLength(2);
      rerender(at(null, answered, 2));
      expect(screen.getAllByText("on its way")).toHaveLength(1);
      held.row = null;
    });
  });

  it("reports leaving and returning to the newest message once each", () => {
    const onAway = vi.fn();
    renderComponent(
      <TimelineList
        rows={rows}
        renderMessage={() => null}
        onLoadOlder={vi.fn()}
        onAwayFromEndChange={onAway}
        onTopDayChange={vi.fn()}
      />,
    );
    const onScroll = listProps.current.onScroll as (e: unknown) => void;
    const at = (y: number) => ({
      nativeEvent: {
        contentOffset: { y },
        contentSize: { height: 2000 },
        layoutMeasurement: { height: 800 },
      },
    });
    onScroll(at(100));
    onScroll(at(50));
    onScroll(at(1200));
    expect(onAway.mock.calls).toEqual([[true], [false]]);
  });

  // Its screen says "at the newest" when a scroll there starts. One that is
  // stopped on the way has to take that back.
  it("says where it is each time a scroll stops", () => {
    const onAway = vi.fn();
    renderComponent(
      <TimelineList
        rows={rows}
        renderMessage={() => null}
        onLoadOlder={vi.fn()}
        onAwayFromEndChange={onAway}
        onTopDayChange={vi.fn()}
      />,
    );
    const at = (y: number) => ({
      nativeEvent: {
        contentOffset: { y },
        contentSize: { height: 2000 },
        layoutMeasurement: { height: 800 },
      },
    });
    const { onScroll, onScrollEndDrag, onMomentumScrollEnd } =
      listProps.current as Record<string, (e: unknown) => void>;
    onScroll(at(100));
    onAway.mockClear();
    onScroll(at(300));
    expect(onAway).not.toHaveBeenCalled();
    onScrollEndDrag(at(300));
    expect(onAway).toHaveBeenLastCalledWith(true);
    onAway.mockClear();
    onMomentumScrollEnd(at(300));
    expect(onAway).toHaveBeenLastCalledWith(true);
    onScroll(at(1200));
    onMomentumScrollEnd(at(1200));
    expect(onAway).toHaveBeenLastCalledWith(false);
  });

  // The reply above loses its buttons when a newer one comes: the chat gets
  // shorter with no scroll to report it.
  it("is back at the newest once the chat shrank to it, and never leaves by growing", () => {
    const onAway = vi.fn();
    renderComponent(
      <TimelineList
        rows={rows}
        renderMessage={() => null}
        onLoadOlder={vi.fn()}
        onAwayFromEndChange={onAway}
        onTopDayChange={vi.fn()}
      />,
    );
    const onScroll = listProps.current.onScroll as (e: unknown) => void;
    const onSize = listProps.current.onContentSizeChange as (
      width: number,
      height: number,
    ) => void;
    onSize(400, 2000);
    onScroll({
      nativeEvent: {
        contentOffset: { y: 900 },
        contentSize: { height: 2000 },
        layoutMeasurement: { height: 800 },
      },
    });
    onSize(400, 1990);
    expect(onAway.mock.calls).toEqual([[true]]);
    onSize(400, 1700);
    onSize(400, 2600);
    expect(onAway.mock.calls).toEqual([[true], [false]]);
  });

  // Measured on Android: the scroll that follows still carries the old height.
  it("goes by the newest height, not the one a late scroll carries", () => {
    const onAway = vi.fn();
    renderComponent(
      <TimelineList
        rows={rows}
        renderMessage={() => null}
        onLoadOlder={vi.fn()}
        onAwayFromEndChange={onAway}
        onTopDayChange={vi.fn()}
      />,
    );
    const onScroll = listProps.current.onScroll as (e: unknown) => void;
    const onSize = listProps.current.onContentSizeChange as (
      width: number,
      height: number,
    ) => void;
    onSize(400, 6350);
    onSize(400, 5943);
    onScroll({
      nativeEvent: {
        contentOffset: { y: 5260 },
        contentSize: { height: 6350 },
        layoutMeasurement: { height: 682 },
      },
    });
    expect(onAway).not.toHaveBeenCalled();
  });

  it("reports whether the watched message is on screen, once per change", () => {
    const onWatched = vi.fn();
    const list = (watchedId: number | null) => (
      <TimelineList
        rows={rows}
        renderMessage={() => null}
        onLoadOlder={vi.fn()}
        onAwayFromEndChange={vi.fn()}
        onTopDayChange={vi.fn()}
        watchedId={watchedId}
        onWatchedVisibleChange={onWatched}
      />
    );
    const { rerender } = renderComponent(list(1));
    const see = (visible: TimelineRow[]) =>
      (listProps.current.onViewableItemsChanged as (i: unknown) => void)({
        viewableItems: visible.map((item, index) => ({ item, index })),
      });
    see(rows);
    see([rows[1]]);
    see([rows[0]]);
    see(rows);
    expect(onWatched.mock.calls).toEqual([[true], [false], [true]]);
    // Another message is watched: the last report is judged again for it.
    rerender(list(2));
    expect(onWatched).toHaveBeenLastCalledWith(false);
  });
});

describe("TimelineList in the past", () => {
  it("opens at the row asked for, pages both ways and never follows the end", () => {
    const onLoadNewer = vi.fn();
    const onEnd = vi.fn();
    const draw = (index: number) => (
      <TimelineList
        rows={rows}
        renderMessage={() => null}
        onLoadOlder={vi.fn()}
        onAwayFromEndChange={vi.fn()}
        onTopDayChange={vi.fn()}
        past={{ startAt: { index, viewPosition: 0.3 }, onLoadNewer, onEnd }}
      />
    );
    const view = renderComponent(draw(1));
    const start = { index: 1, viewPosition: 0.3 };
    expect(listProps.current).toMatchObject({
      initialScrollAtEnd: false,
      maintainScrollAtEnd: false,
      initialScrollIndex: start,
      onEndReached: onLoadNewer,
    });
    // Older messages came in above: where it opened stays where it was.
    view.rerender(draw(51));
    expect(listProps.current.initialScrollIndex).toEqual(start);
    // Told of the end once a scroll stops there, not on the way.
    const stop = (name: string, y: number) =>
      (listProps.current[name] as (e: unknown) => void)({
        nativeEvent: {
          contentOffset: { y },
          contentSize: { height: 2000 },
          layoutMeasurement: { height: 800 },
        },
      });
    stop("onMomentumScrollEnd", 1100);
    stop("onScroll", 1200);
    expect(onEnd).not.toHaveBeenCalled();
    stop("onMomentumScrollEnd", 1199);
    stop("onScrollEndDrag", 1200);
    expect(onEnd).toHaveBeenCalledTimes(2);
  });
});

describe("keeping an opened part in view", () => {
  /** A heading 60 high in the list, and the space that opens under it. */
  const laid = { top: 0, part: 0, connected: true };
  const at = (top: () => number, height: () => number) =>
    ({
      box: () =>
        laid.connected
          ? { pageY: 100 + top() - phone.scrollTop, height: height() }
          : null,
      getBoundingClientRect: () => ({ top: 100 + top() - phone.scrollTop }),
    }) as unknown as ViewInstance;
  const heading = at(
    () => laid.top,
    () => 60,
  );
  const part = at(
    () => laid.top + 60,
    () => laid.part,
  );
  /** Where the heading is on the screen. */
  const shownAt = () => laid.top - phone.scrollTop;
  const frames = (n = 1) =>
    act(() => {
      vi.advanceTimersByTime(16 * n);
    });
  const ref = React.createRef<TimelineListHandle>();
  const onRestAtEnd = vi.fn();
  const list = (stay = true) => (
    <TimelineList
      ref={ref}
      rows={rows}
      renderMessage={() => null}
      stay={stay}
      onLoadOlder={vi.fn()}
      onAwayFromEndChange={vi.fn()}
      onRestAtEnd={onRestAtEnd}
      onTopDayChange={vi.fn()}
    />
  );
  const press = () => act(() => ref.current!.keepInView(heading, part));
  /** The space opens a step a frame, and the chat grows with it. */
  const grow = (to: number, step = 40) => {
    while (laid.part < to) {
      const by = Math.min(step, to - laid.part);
      laid.part += by;
      phone.scrollHeight += by;
      frames();
    }
    frames(2);
  };

  beforeEach(() => {
    vi.useFakeTimers();
    Object.assign(phone, { scrollTop: 1500, scrollHeight: 2000, scrolls: [] });
    Object.assign(laid, { top: 1850, part: 0, connected: true });
    onRestAtEnd.mockClear();
  });
  afterEach(() => vi.useRealTimers());

  it("scrolls up in step with a part that opens at the end, and shows it all", () => {
    renderComponent(list());
    press();
    grow(200);
    // With the next heading or the card's buttons, and air under them.
    expect(shownAt() + 60 + 200 + 60).toBe(500);
    // Never past what there was to scroll to, and never back.
    expect(phone.scrolls).toEqual([...phone.scrolls].sort((a, b) => a - b));
    expect(phone.scrolls.length).toBeGreaterThan(2);
  });

  it("never lets the heading go under the day's pill", () => {
    renderComponent(list());
    press();
    grow(1200);
    expect(shownAt()).toBe(52);
  });

  it("scrolls nothing for a part that fits", () => {
    laid.top = 1600;
    renderComponent(list());
    press();
    grow(200);
    expect(phone.scrolls).toEqual([]);
  });

  it("holds the heading still while a part above it closes", () => {
    laid.top = 1700;
    renderComponent(list());
    press();
    for (let i = 0; i < 5; i++) {
      laid.top -= 30;
      laid.part += 30;
      frames();
    }
    frames(2);
    expect(shownAt()).toBe(200);
  });

  it("puts the heading back when the list moves the chat by itself", () => {
    laid.top = 1700;
    renderComponent(list());
    press();
    // The part opens while one above it closes: the hook has scrolled.
    laid.top -= 30;
    laid.part += 30;
    frames(2);
    expect(phone.scrolls.length).toBeGreaterThan(0);
    // Then the list makes room for the row that grew.
    laid.part += 100;
    phone.scrollHeight += 100;
    phone.scrollTop += 100;
    frames(2);
    expect(shownAt()).toBe(200);
  });

  it("goes on when the part loads later, and leaves the chat alone once it is scrolled", () => {
    renderComponent(list());
    press();
    grow(80);
    frames(60);
    const grown = () =>
      act(() =>
        (
          listProps.current.onContentSizeChange as (
            w: number,
            h: number,
          ) => void
        )(390, phone.scrollHeight),
      );
    laid.part += 100;
    phone.scrollHeight += 100;
    // Nothing is looked at any more, so the phone can rest.
    expect(vi.getTimerCount()).toBe(0);
    grown();
    frames(2);
    expect(shownAt() + 60 + 180 + 60).toBe(500);
    act(() => (listProps.current.onScrollBeginDrag as () => void)());
    phone.scrolls = [];
    laid.part += 100;
    phone.scrollHeight += 100;
    grown();
    frames(4);
    expect(phone.scrolls).toEqual([]);
  });

  it.each(["the end is followed again", "the card is gone"])(
    "stops when %s",
    (why) => {
      const { rerender } = renderComponent(list());
      press();
      grow(80);
      phone.scrolls = [];
      if (why === "the card is gone") laid.connected = false;
      else rerender(list(false));
      grow(300);
      expect(phone.scrolls).toEqual([]);
    },
  );

  it("tells when the user's own scroll stops at the end", () => {
    renderComponent(list());
    const stop = (y: number) =>
      act(() =>
        (listProps.current.onScrollEndDrag as (e: object) => void)({
          nativeEvent: {
            contentOffset: { y },
            contentSize: { height: 2000 },
            layoutMeasurement: { height: 500 },
          },
        }),
      );
    stop(900);
    expect(onRestAtEnd).not.toHaveBeenCalled();
    stop(1500);
    expect(onRestAtEnd).toHaveBeenCalledOnce();
  });
});
