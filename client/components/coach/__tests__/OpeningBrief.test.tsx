// @vitest-environment jsdom
import { act, fireEvent, screen } from "@testing-library/react";
import * as RN from "react-native";
import { renderComponent } from "../../../../test/utils/render-component";
import { reactProps } from "../../../../test/utils/react-props";
import { Spacing } from "@/constants/theme";
import OpeningBrief from "../OpeningBrief";
import { renderOpeningBrief, type BriefInput } from "@shared/lib/opening-brief";

// The Pressable mock drops `style`; this stand-in keeps the press behaviour
// and records the pill's flattened style on a wrapper the tests can read.
vi.mock("@/components/PressableScale", async () => {
  const RNMock = await import("react-native");
  return {
    PressableScale: ({
      style,
      ...rest
    }: { style?: RN.StyleProp<RN.ViewStyle> } & Record<string, unknown>) => (
      <div data-pill-style={JSON.stringify(RNMock.StyleSheet.flatten(style))}>
        <RNMock.Pressable {...rest} />
      </div>
    ),
  };
});

const input: BriefInput = {
  localHour: 14,
  name: "Will",
  consumedCalories: 820,
  calorieGoal: 1949,
  consumedProtein: 42,
  proteinGoal: 120,
  tonightPlan: "Lentil stew",
  expiringPantry: [],
  suggestions: ["High-protein snack?", "Log lunch", "Swap dinner", "Extra"],
  reminder: null,
};

function setup(over: Partial<BriefInput> = {}) {
  const props = {
    brief: renderOpeningBrief({ ...input, ...over }, "full"),
    onSend: vi.fn(),
    onQuickLog: vi.fn(),
    onShown: vi.fn(),
    onDismiss: vi.fn(),
    onDrop: vi.fn(),
  };
  const utils = renderComponent(<OpeningBrief {...props} />);
  return { ...utils, props };
}

it("shows the greeting, recap, three stat tiles and the pointer", () => {
  setup();
  expect(screen.getByText("Good afternoon, Will.")).toBeTruthy();
  expect(
    screen.getByText(
      "You're at 820 of 1,949 calories. Protein is behind at 42 of 120 g.",
    ),
  ).toBeTruthy();
  expect(screen.getByText("1,129")).toBeTruthy();
  expect(screen.getByText("78 g")).toBeTruthy();
  expect(screen.getByText("Lentil stew")).toBeTruthy();
  expect(screen.getByText("Tonight's plan is Lentil stew.")).toBeTruthy();
});

// Owner's Samsung, 2026-12-15 evening: a lone calories tile with no
// sentence beside it. The bubble shrinks to its content, so a tile that
// starts from zero width (flex: 1) drew as an empty pill.
it("sizes a lone stat tile by its text, not from zero", () => {
  setup({
    localHour: 19,
    consumedCalories: 0,
    consumedProtein: 0,
    proteinGoal: null,
    tonightPlan: null,
  });
  expect(screen.queryByText(/protein left today/)).toBeNull();
  const tile = screen.getByText("1,949").parentElement!;
  expect(["", "auto"]).toContain(tile.style.flexBasis);
  expect(tile.style.flexGrow).toBe("1");
});

it("reads as one coach message to a screen reader once the chat has started", () => {
  const brief = renderOpeningBrief(input, "full");
  renderComponent(
    <OpeningBrief
      brief={brief}
      onSend={vi.fn()}
      onQuickLog={vi.fn()}
      showGreeting={false}
    />,
  );
  expect(
    screen.getByLabelText(`NutriCoach: ${brief.text.replace(/\n+/g, " ")}`),
  ).toBeTruthy();
});

// Owner 2026-12-14: only the greeting sits mid-screen; the rest is an
// ordinary coach message at the bottom of the chat.
it("sets the greeting apart as a heading, outside the coach message", () => {
  setup();
  const greeting = screen.getByText("Good afternoon, Will.");
  expect(greeting.getAttribute("role")).toBe("header");
  expect(screen.getByTestId("brief-message").contains(greeting)).toBe(false);
  expect(
    screen
      .getByTestId("brief-message")
      .contains(screen.getByText("Tonight's plan is Lentil stew.")),
  ).toBe(true);
});

it("drops the greeting once the chat has a message", () => {
  renderComponent(
    <OpeningBrief
      brief={renderOpeningBrief(input, "full")}
      onSend={vi.fn()}
      onQuickLog={vi.fn()}
      showGreeting={false}
    />,
  );
  expect(screen.queryByText("Good afternoon, Will.")).toBeNull();
  expect(screen.getByText("Tonight's plan is Lentil stew.")).toBeTruthy();
});

it("never shows the server's starter prompts", () => {
  renderComponent(
    <OpeningBrief
      brief={renderOpeningBrief(input, "full")}
      onSend={vi.fn()}
      onQuickLog={vi.fn()}
    />,
  );
  expect(screen.queryByTestId("brief-starters")).toBeNull();
  expect(screen.queryByLabelText("High-protein snack?")).toBeNull();
});

// Owner 2026-12-14: answers are ordinary chips under the bubble, each as
// wide as its label, not a stretched 2x2 grid.
it("sizes each answer chip to its label", () => {
  setup({
    reminder: {
      type: "commitment",
      notebookEntryId: 3,
      label: "overnight oats",
    },
  });
  const lead = "You were going to try overnight oats. How's that going?";
  for (const a of ["Going well", "Sort of", "Not yet", "Drop it"]) {
    const style = JSON.parse(
      screen
        .getByLabelText(`${a}, ${lead}`)
        .closest("[data-pill-style]")!
        .getAttribute("data-pill-style")!,
    ) as Record<string, unknown>;
    expect(style.flexBasis).toBeUndefined();
    expect(style.flexGrow).toBeUndefined();
  }
});

// The 36pt answers reach 44pt through a 4pt hitSlop, which RN clips to the
// parent: the row needs that much room above and below.
it("gives the answers' hitSlop room inside their row", () => {
  setup({
    reminder: { type: "commitment", notebookEntryId: 3, label: "oats" },
  });
  expect(screen.getByTestId("brief-answers").style.paddingTop).toBe("4px");
  expect(screen.getByTestId("brief-answers").style.paddingBottom).toBe("4px");
});

// Owner 2026-12-14: a plain chat bubble with chips; no coach mark beside it
// and no accent bar down its side.
it("is a plain chat bubble, with no coach mark beside it", () => {
  setup();
  const bubble = screen.getByTestId("brief-message");
  expect(
    bubble.parentElement!.querySelector('[data-testid="coach-mark"]'),
  ).toBeNull();
  expect(bubble.style.backgroundColor).not.toBe("");
  expect(bubble.style.borderBottomLeftRadius).not.toBe("");
});

it("draws no accent bar beside the reminder", () => {
  setup({
    reminder: { type: "commitment", notebookEntryId: 3, label: "oats" },
  });
  const bubble = screen.getByTestId("brief-message");
  for (const el of [bubble, ...bubble.querySelectorAll("*")]) {
    expect((el as HTMLElement).style?.borderLeftWidth ?? "").toBe("");
  }
});

// Owner 2026-12-14 (research round): the greeting is a lockup, the coach
// mark above it and the day's recap as a grey line under it. The bubble
// holds only the coach's question.
it("draws the coach mark above the greeting and the recap under it", () => {
  const { props } = setup();
  const lockup = screen.getByTestId("brief-lockup");
  const mark = screen.getByTestId("coach-mark");
  const greeting = screen.getByText("Good afternoon, Will.");
  const subline = screen.getByTestId("brief-subline");
  expect(lockup.contains(mark)).toBe(true);
  expect(subline.textContent).toBe(props.brief.recap);
  // Document order: the mark, then the greeting, then the subline.
  expect(
    mark.compareDocumentPosition(greeting) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  expect(
    greeting.compareDocumentPosition(subline) &
      Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  expect(screen.getByTestId("brief-message").textContent).not.toContain(
    props.brief.recap,
  );
});

it("keeps only the check-in question in the bubble", () => {
  const { props } = setup({
    consumedCalories: 0,
    consumedProtein: 0,
    reminder: { type: "commitment", notebookEntryId: 3, label: "oats" },
  });
  const lead = props.brief.reminder!.lead;
  const bubble = screen.getByTestId("brief-message");
  expect(bubble.textContent).toBe(lead);
  expect(bubble.getAttribute("aria-label")).toBe(`NutriCoach: ${lead}`);
  expect(screen.getByTestId("brief-subline").textContent).toBe(
    props.brief.recap,
  );
  expect(bubble.contains(screen.getByTestId("brief-answers"))).toBe(false);
});

it("puts the recap back in the bubble once the greeting has gone", () => {
  const brief = renderOpeningBrief(
    {
      ...input,
      reminder: { type: "commitment", notebookEntryId: 3, label: "oats" },
    },
    "full",
  );
  renderComponent(
    <OpeningBrief
      brief={brief}
      onSend={vi.fn()}
      onQuickLog={vi.fn()}
      showGreeting={false}
    />,
  );
  expect(screen.queryByTestId("brief-lockup")).toBeNull();
  expect(screen.getByTestId("brief-message").textContent).toContain(
    brief.recap,
  );
});

it("draws no bubble when the brief is only a recap", () => {
  renderComponent(
    <OpeningBrief
      brief={renderOpeningBrief(input, "short")}
      onSend={vi.fn()}
      onQuickLog={vi.fn()}
    />,
  );
  expect(screen.getByTestId("brief-subline")).toBeTruthy();
  expect(screen.queryByTestId("brief-message")).toBeNull();
});

// The user's bubble is backgroundTertiary (tan); the coach's is the white
// card surface with a hairline, so the two never read as one speaker.
it("colours the coach bubble apart from the user's", () => {
  setup({
    reminder: { type: "commitment", notebookEntryId: 3, label: "oats" },
  });
  const bubble = screen.getByTestId("brief-message");
  expect(bubble.style.backgroundColor).toBe("rgb(255, 255, 255)");
  expect(bubble.style.borderColor).not.toBe("");
});

// Owner 2026-12-14 (Batch 1): the lockup centres on the whole chat, not on
// the space the bubble leaves, so it pads its top by the bubble's height.
it("centres the greeting on the whole chat, not the space above the bubble", async () => {
  setup({
    reminder: { type: "commitment", notebookEntryId: 3, label: "oats" },
  });
  const lockup = screen.getByTestId("brief-lockup");
  const top = () =>
    (RN.StyleSheet.flatten(reactProps(lockup).style as RN.ViewStyle) ?? {})
      .paddingTop;
  expect(top()).toBe(Spacing.xl);
  const group = screen.getByTestId("brief-group");
  await act(async () => {
    (reactProps(group).onLayout as (e: unknown) => void)({
      nativeEvent: { layout: { height: 140 } },
    });
  });
  expect(top()).toBe(Spacing.xl + 140);
});

it("sets the greeting at 24pt", () => {
  setup();
  const greeting = screen.getByText("Good afternoon, Will.");
  expect(
    RN.StyleSheet.flatten(reactProps(greeting).style as RN.TextStyle)?.fontSize,
  ).toBe(24);
});

// The list already pads 12pt; the empty chat's bubble and chips add nothing,
// so their edge is the composer's. In a thread they keep the bubbles' inset.
it("lines the empty chat's bubble up with the composer", () => {
  setup({
    reminder: { type: "commitment", notebookEntryId: 3, label: "oats" },
  });
  const pad = () =>
    RN.StyleSheet.flatten(
      reactProps(screen.getByTestId("brief-group")).style as RN.ViewStyle,
    )?.paddingHorizontal;
  expect(pad()).toBe(0);
});

it("keeps the bubbles' inset once the greeting has gone", () => {
  renderComponent(
    <OpeningBrief
      brief={renderOpeningBrief(
        {
          ...input,
          reminder: { type: "commitment", notebookEntryId: 3, label: "oats" },
        },
        "full",
      )}
      onSend={vi.fn()}
      onQuickLog={vi.fn()}
      showGreeting={false}
    />,
  );
  expect(
    RN.StyleSheet.flatten(
      reactProps(screen.getByTestId("brief-group")).style as RN.ViewStyle,
    )?.paddingHorizontal,
  ).toBe(Spacing.lg);
});

// The bubble and its chips sit on the composer as one group.
it("adds no space under the chips", () => {
  setup({
    reminder: { type: "commitment", notebookEntryId: 3, label: "oats" },
  });
  expect(screen.getByTestId("opening-brief").style.marginBottom).toBe("");
});

it("leads with the reminder and answers it with a send", () => {
  const { props } = setup({
    reminder: {
      type: "commitment",
      notebookEntryId: 3,
      label: "overnight oats",
    },
  });
  const lead = "You were going to try overnight oats. How's that going?";
  expect(screen.getByText(lead)).toBeTruthy();
  fireEvent.click(screen.getByLabelText(`Going well, ${lead}`));
  expect(props.onSend).toHaveBeenCalledWith("It's going well");
});

it("opens Quick Log from a missed-meal reminder", () => {
  const { props } = setup({
    consumedCalories: 0,
    consumedProtein: 0,
    reminder: { type: "meal-log" },
  });
  fireEvent.click(screen.getByLabelText("Log lunch, Want to log lunch?"));
  expect(props.onQuickLog).toHaveBeenCalledTimes(1);
  expect(props.onSend).not.toHaveBeenCalled();
});

it("reports that it was shown, once", () => {
  const { props, rerender } = setup();
  rerender(<OpeningBrief {...props} />);
  expect(props.onShown).toHaveBeenCalledTimes(1);
});

it("Not today clears just that reminder, sends nothing and hides it", () => {
  const { props } = setup({
    consumedCalories: 0,
    consumedProtein: 0,
    reminder: { type: "meal-log" },
  });
  fireEvent.click(screen.getByLabelText("Not today, Want to log lunch?"));
  expect(props.onDismiss).toHaveBeenCalledWith("meal-log");
  expect(props.onSend).not.toHaveBeenCalled();
  expect(screen.queryByText("Want to log lunch?")).toBeNull();
});

// Accessibility audit 2026-11-21: the reminder vanished with no word.
it("Not today announces that it is done, once", () => {
  const announce = vi.spyOn(RN.AccessibilityInfo, "announceForAccessibility");
  announce.mockClear();
  setup({
    consumedCalories: 0,
    consumedProtein: 0,
    reminder: { type: "meal-log" },
  });
  expect(announce).not.toHaveBeenCalled();
  fireEvent.click(screen.getByLabelText("Not today, Want to log lunch?"));
  expect(announce).toHaveBeenCalledTimes(1);
  expect(announce).toHaveBeenCalledWith("Okay, not today.");
  announce.mockRestore();
});

it("Drop it hands over the commitment and its message", () => {
  const { props } = setup({
    reminder: {
      type: "commitment",
      notebookEntryId: 3,
      label: "overnight oats",
    },
  });
  fireEvent.click(
    screen.getByLabelText(
      "Drop it, You were going to try overnight oats. How's that going?",
    ),
  );
  expect(props.onDrop).toHaveBeenCalledWith(3, "I want to drop it");
});

// Owner 2026-12-14: one pill style, the Plan tab's action pills. The answers
// used to mix a filled first button with outlined ones.
it("draws every answer as the same outline-free tinted pill", () => {
  setup({
    reminder: {
      type: "commitment",
      notebookEntryId: 3,
      label: "overnight oats",
    },
  });
  const lead = "You were going to try overnight oats. How's that going?";
  const pills = [
    ...["Going well", "Sort of", "Not yet", "Drop it"].map((a) =>
      screen.getByLabelText(`${a}, ${lead}`),
    ),
  ];
  const styles = pills.map(
    (p) =>
      JSON.parse(
        p.closest("[data-pill-style]")!.getAttribute("data-pill-style")!,
      ) as Record<string, unknown>,
  );
  expect(new Set(styles.map((s) => s.backgroundColor)).size).toBe(1);
  expect(styles[0].backgroundColor).toEqual(expect.any(String));
  for (const s of styles) {
    expect(s.borderWidth).toBeUndefined();
    expect(s.borderRadius).toBe(9999);
    // Owner 2026-12-14: smaller pills under the message than the page's.
    expect(s.minHeight).toBe(36);
  }
});

// Coach sheet slice 3 (owner 2026-12-15): the check-in answers show only
// while the text field is focused; the chat decides, the brief obeys.
it("hides the check-in answers when told to, keeping the question", () => {
  const props = {
    brief: renderOpeningBrief(
      {
        ...input,
        reminder: { type: "commitment", notebookEntryId: 3, label: "oats" },
      },
      "full",
    ),
    onSend: vi.fn(),
    onQuickLog: vi.fn(),
  };
  const { rerender } = renderComponent(
    <OpeningBrief {...props} answersVisible={false} />,
  );
  expect(screen.queryByTestId("brief-answers")).toBeNull();
  expect(screen.getByTestId("brief-message").textContent).toBe(
    props.brief.reminder!.lead,
  );
  rerender(<OpeningBrief {...props} answersVisible />);
  expect(screen.getByTestId("brief-answers")).toBeTruthy();
});
