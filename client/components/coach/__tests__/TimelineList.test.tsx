// @vitest-environment jsdom
import React from "react";
import { screen } from "@testing-library/react";
import { renderComponent } from "../../../../test/utils/render-component";
import { TimelineList } from "../TimelineList";
import type { TimelineRow } from "../timeline-utils";

// A plain stand-in for the list: renders every row in order, plus the footer.
const listProps = vi.hoisted(() => ({
  current: {} as Record<string, unknown>,
}));
vi.mock("@legendapp/list/react-native", () => ({
  LegendList: (props: {
    data: TimelineRow[];
    renderItem: (i: { item: TimelineRow; index: number }) => React.ReactNode;
    ListFooterComponent?: React.ReactNode;
  }) => {
    listProps.current = props;
    return (
      <div>
        {props.data.map((item, index) => (
          <div key={item.key}>{props.renderItem({ item, index })}</div>
        ))}
        {props.ListFooterComponent}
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
