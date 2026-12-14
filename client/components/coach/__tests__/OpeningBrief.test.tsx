// @vitest-environment jsdom
import { fireEvent, screen } from "@testing-library/react";
import * as RN from "react-native";
import { renderComponent } from "../../../../test/utils/render-component";
import OpeningBrief, { BriefStarters } from "../OpeningBrief";
import { renderOpeningBrief, type BriefInput } from "@shared/lib/opening-brief";

const mockHasUsed = vi.hoisted(() => ({ value: true }));
vi.mock("@/lib/feature-tips-storage", () => ({
  hasUsedFeature: () => mockHasUsed.value,
}));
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
  // The chat docks the starters above the composer, apart from the brief.
  const utils = renderComponent(
    <>
      <OpeningBrief {...props} />
      <BriefStarters
        suggestions={props.brief.suggestions}
        onSend={props.onSend}
      />
    </>,
  );
  return { ...utils, props };
}

beforeEach(() => {
  mockHasUsed.value = true;
});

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

it("reads as one coach message to a screen reader", () => {
  const { props } = setup();
  expect(
    screen.getByLabelText(
      `NutriCoach: ${props.brief.text.replace(/\n+/g, " ")}`,
    ),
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

it("sends a chip when tapped", () => {
  const { props } = setup();
  fireEvent.click(screen.getByLabelText("High-protein snack?"));
  expect(props.onSend).toHaveBeenCalledWith("High-protein snack?");
});

it("lists every starter prompt together, so none hides off the edge", () => {
  setup();
  const group = screen.getByTestId("brief-starters");
  for (const label of ["High-protein snack?", "Log lunch", "Swap dinner"]) {
    expect(group.contains(screen.getByLabelText(label))).toBe(true);
  }
});

it("keeps the starters out of the brief itself", () => {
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

// A sideways ScrollView grows to fill its column unless told not to: the row
// once took the whole empty chat as one giant pill.
it("keeps the starter row its pills' height", () => {
  setup();
  expect(screen.getByTestId("brief-starters").style.flexGrow).toBe("0");
});

// One long prompt once filled the whole row and hid the rest off the edge.
it("caps each starter's width, so the next one peeks in", () => {
  setup();
  const style = JSON.parse(
    screen
      .getByLabelText("High-protein snack?")
      .closest("[data-pill-style]")!
      .getAttribute("data-pill-style")!,
  ) as Record<string, unknown>;
  expect(style.maxWidth).toBe(260);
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
  expect(screen.queryByTestId("coach-mark")).toBeNull();
  const bubble = screen.getByTestId("brief-message");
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

it("keeps the reminder's recap inside the bubble, above the chips", () => {
  const { props } = setup({
    consumedCalories: 0,
    consumedProtein: 0,
    reminder: { type: "commitment", notebookEntryId: 3, label: "oats" },
  });
  const bubble = screen.getByTestId("brief-message");
  expect(bubble.textContent).toContain(props.brief.recap);
  expect(bubble.contains(screen.getByTestId("brief-answers"))).toBe(false);
});

it("shows at most three chips, keeping room for a feature not yet used", () => {
  setup();
  expect(screen.queryByLabelText("Extra")).toBeNull();
  expect(screen.getByLabelText("Swap dinner")).toBeTruthy();

  mockHasUsed.value = false;
  setup();
  expect(screen.getAllByLabelText("Help me import a recipe")).toHaveLength(1);
  expect(screen.getAllByLabelText("Swap dinner")).toHaveLength(1);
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
// used to mix a filled first button with outlined ones, and the starters had
// a third, beige outline.
it("draws every answer and starter as the same outline-free tinted pill", () => {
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
    screen.getByLabelText("High-protein snack?"),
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
