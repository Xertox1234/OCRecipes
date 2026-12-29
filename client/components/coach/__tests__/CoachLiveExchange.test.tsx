// @vitest-environment jsdom
import React from "react";
import { act, screen } from "@testing-library/react";
import { AccessibilityInfo } from "react-native";
import { renderComponent } from "../../../../test/utils/render-component";
import { CoachLiveExchange } from "../CoachLiveExchange";
import { createStreamTextStore } from "@/hooks/useCoachStream";

vi.mock("@/components/kit/LineDrawing", () => ({
  LineDrawing: (p: { shape: string }) => (
    <i data-testid="line" data-shape={p.shape} />
  ),
}));
const lines = () =>
  screen.queryAllByTestId("line").map((l) => l.getAttribute("data-shape"));

const exchange = (pendingReply: string | null, questionSaved = false) => (
  <CoachLiveExchange
    sentText="None of these"
    questionSaved={questionSaved}
    photoKind={null}
    isStreaming={false}
    textStore={createStreamTextStore()}
    pendingReply={pendingReply}
  />
);

describe("CoachLiveExchange", () => {
  it("holds a finished reply's words until they are saved", () => {
    renderComponent(exchange("Here you go"));
    expect(screen.getByText("Here you go")).toBeTruthy();
    // Under them, flat, until then.
    expect(lines()).toEqual(["flat"]);
    expect(screen.queryByText("Thinking")).toBeNull();
  });

  it("draws the reply as its saved copy will be, first sentence first", () => {
    const { rerender } = renderComponent(
      streaming(createStreamTextStore({ content: "Good choice. Add ri" })),
    );
    expect(screen.getByText("Good choice.")).toBeTruthy();
    expect(screen.getByText("Add ri")).toBeTruthy();
    expect(screen.queryByTestId("coach-mark")).toBeNull();
    rerender(exchange("Good choice. Add rice."));
    expect(screen.getByText("Good choice.")).toBeTruthy();
    expect(screen.getByText("Add rice.")).toBeTruthy();
  });

  it("leaves the question to the timeline once it is saved", () => {
    const { rerender } = renderComponent(exchange("Here you go"));
    expect(screen.getByText("None of these")).toBeTruthy();
    rerender(exchange("Here you go", true));
    expect(screen.queryByText("None of these")).toBeNull();
    expect(screen.getByText("Here you go")).toBeTruthy();
  });

  it("keeps the line up for a reply that is only a card", () => {
    renderComponent(exchange(""));
    expect(lines()).toEqual(["flat"]);
    expect(screen.getByText("Thinking")).toBeTruthy();
  });

  const streaming = (store: ReturnType<typeof createStreamTextStore>) => (
    <CoachLiveExchange
      sentText="What can I cook?"
      questionSaved
      photoKind={null}
      isStreaming
      textStore={store}
      pendingReply={null}
    />
  );

  it("draws one line that shows the step the Coach is on", () => {
    const store = createStreamTextStore();
    renderComponent(streaming(store));
    expect(lines()).toEqual(["flat"]);
    expect(screen.getByText("Thinking")).toBeTruthy();
    act(() => store.setStatus("Thinking…"));
    expect(screen.getByText("Thinking")).toBeTruthy();
    act(() => store.setStatus("Checking your pantry…", "get_pantry_items"));
    expect(lines()).toEqual(["jar"]);
    expect(screen.getByText("Checking your pantry")).toBeTruthy();
    // No grey card stands in for one that may not come.
    expect(screen.queryByRole("progressbar")).toBeNull();
  });

  it("leaves saying the steps to the reply's own speech", () => {
    const say = vi.spyOn(
      AccessibilityInfo,
      "announceForAccessibilityWithOptions",
    );
    say.mockClear();
    const store = createStreamTextStore();
    renderComponent(streaming(store));
    act(() => store.setStatus("Checking your pantry…", "get_pantry_items"));
    expect(say).not.toHaveBeenCalled();
    expect(
      screen.getByText("Checking your pantry").getAttribute("aria-live"),
    ).toBeNull();
  });

  it.each([
    ["photo", "Looking at your photo"],
    ["barcode", "Looking up that barcode"],
  ] as const)("says what it does with a %s", (kind, words) => {
    renderComponent(
      <CoachLiveExchange
        sentText="A photo"
        questionSaved
        photoKind={kind}
        isStreaming={false}
        textStore={createStreamTextStore()}
        pendingReply={null}
      />,
    );
    expect(lines()).toEqual(["flat"]);
    expect(screen.getByText(words)).toBeTruthy();
  });

  it("shows a step taken after the words began, under them", () => {
    renderComponent(
      streaming(
        createStreamTextStore({
          content: "Let me look.",
          status: "Checking your pantry…",
          tool: "get_pantry_items",
        }),
      ),
    );
    expect(lines()).toEqual(["jar"]);
    expect(screen.getByText("Let me look.")).toBeTruthy();
    expect(screen.getByText("Checking your pantry")).toBeTruthy();
  });

  it("holds the place of each card that is coming until it is saved", () => {
    const store = createStreamTextStore({
      content: "Here is your day",
      pendingSlots: ["trail", "tall", null, "row"],
    });
    const { rerender } = renderComponent(streaming(store));
    expect(screen.getAllByTestId("pending-card-outline")).toHaveLength(2);
    // The line is the first of them now.
    expect(lines()).toEqual([]);
    rerender(
      <CoachLiveExchange
        sentText="What can I cook?"
        questionSaved
        photoKind={null}
        isStreaming={false}
        textStore={store}
        pendingReply="Here is your day"
      />,
    );
    expect(screen.getAllByTestId("pending-card-outline")).toHaveLength(2);
  });

  it("is one line from the question to the card", () => {
    const store = createStreamTextStore();
    renderComponent(streaming(store));
    const line = screen.getByTestId("line").parentElement!.parentElement!;
    act(() => store.setStatus("Looking up eggs…", "lookup_nutrition"));
    act(() => store.setContent("Two eggs"));
    expect(screen.getAllByTestId("line")).toHaveLength(1);
    expect(line.contains(screen.getByTestId("line"))).toBe(true);
    act(() => store.setPendingSlots(["tall"]));
    // The same view: that is what lets it travel.
    expect(screen.getByTestId("pending-card-outline")).toBe(line);
  });

  it("starts again for the next question", () => {
    const store = createStreamTextStore({
      content: "Two eggs",
      pendingSlots: ["tall"],
    });
    renderComponent(streaming(store));
    act(() => {
      store.setContent("");
      store.setPendingSlots([]);
    });
    expect(lines()).toEqual(["flat"]);
    expect(screen.queryByTestId("pending-card-outline")).toBeNull();
  });

  it("holds none for a photo, whose line is up", () => {
    renderComponent(
      <CoachLiveExchange
        sentText="A photo"
        questionSaved
        photoKind="photo"
        isStreaming={false}
        textStore={createStreamTextStore({ pendingSlots: ["tall"] })}
        pendingReply={null}
      />,
    );
    expect(screen.queryByTestId("pending-card-outline")).toBeNull();
  });
});
