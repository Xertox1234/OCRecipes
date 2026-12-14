import { describe, it, expect } from "vitest";
import {
  OPENING_BRIEF_METADATA,
  isOpeningBriefMessage,
  openingBriefMetadata,
  savedBriefStats,
  greetingFor,
  renderOpeningBrief,
  type BriefInput,
} from "../opening-brief";

const base: BriefInput = {
  localHour: 14,
  name: "Will",
  consumedCalories: 820,
  calorieGoal: 1949,
  consumedProtein: 42,
  proteinGoal: 120,
  tonightPlan: null,
  expiringPantry: [],
  suggestions: [],
  reminder: null,
};

const full = (over: Partial<BriefInput> = {}) =>
  renderOpeningBrief({ ...base, ...over }, "full");

describe("greetingFor", () => {
  it("uses the time of day and the name", () => {
    expect(greetingFor(9, "Will")).toBe("Good morning, Will.");
    expect(greetingFor(14, null)).toBe("Good afternoon.");
    expect(greetingFor(19, "Will")).toBe("Good evening, Will.");
  });

  it("switches at 12 and 17", () => {
    expect(greetingFor(11, null)).toBe("Good morning.");
    expect(greetingFor(12, null)).toBe("Good afternoon.");
    expect(greetingFor(17, null)).toBe("Good evening.");
  });
});

describe("recap", () => {
  it("states calories against the goal and protein when behind", () => {
    expect(full().recap).toBe(
      "You're at 820 of 1,949 calories. Protein is behind at 42 of 120 g.",
    );
  });

  it("leaves protein out when it is on track", () => {
    expect(full({ consumedProtein: 120 }).recap).toBe(
      "You're at 820 of 1,949 calories.",
    );
  });

  it("has no 'of' without a calorie goal", () => {
    expect(full({ calorieGoal: null }).recap).toBe(
      "You've logged 820 calories so far.",
    );
  });

  it("says nothing is logged when nothing is", () => {
    expect(full({ consumedCalories: 0, consumedProtein: 0 }).recap).toBe(
      "Nothing logged yet today.",
    );
  });

  it("rounds to whole numbers", () => {
    expect(full({ consumedCalories: 820.6, consumedProtein: 41.6 }).recap).toBe(
      "You're at 821 of 1,949 calories. Protein is behind at 42 of 120 g.",
    );
  });
});

describe("stats", () => {
  it("shows remaining, protein to go and tonight's plan", () => {
    expect(full({ tonightPlan: "Lentil stew" }).stats).toEqual([
      { value: "1,129", label: "Remaining" },
      { value: "78 g", label: "Protein to go" },
      { value: "Lentil stew", label: "Tonight" },
    ]);
  });

  it("shows Over past the goal", () => {
    expect(full({ consumedCalories: 2100 }).stats[0]).toEqual({
      value: "151",
      label: "Over",
    });
  });

  it("is empty without goals", () => {
    expect(full({ calorieGoal: null, proteinGoal: null }).stats).toEqual([]);
  });

  it("cuts a long plan name to 18 characters", () => {
    const tile = full({ tonightPlan: "Slow-cooked chickpea and spinach curry" })
      .stats[2];
    expect(tile.value).toBe("Slow-cooked chick…");
    expect(tile.value).toHaveLength(18);
  });
});

describe("pointer", () => {
  it("pairs expiring pantry with tonight's plan", () => {
    expect(
      full({ expiringPantry: ["spinach"], tonightPlan: "Lentil stew" }).pointer,
    ).toBe("Your spinach expires soon. It could go in tonight's Lentil stew.");
  });

  it("names expiring pantry alone", () => {
    expect(full({ expiringPantry: ["spinach"] }).pointer).toBe(
      "Your spinach expires soon.",
    );
  });

  it("falls back to tonight's plan", () => {
    expect(full({ tonightPlan: "Lentil stew" }).pointer).toBe(
      "Tonight's plan is Lentil stew.",
    );
  });

  it("then the protein gap", () => {
    expect(full().pointer).toBe("78 g protein left today.");
  });

  it("is null when there is nothing to point at", () => {
    expect(full({ consumedProtein: 120 }).pointer).toBeNull();
  });
});

describe("short form", () => {
  it("keeps the greeting, recap and starter chips, without stats or pointer", () => {
    const b = renderOpeningBrief(
      { ...base, tonightPlan: "Lentil stew", suggestions: ["a"] },
      "short",
    );
    expect(b.stats).toEqual([]);
    expect(b.pointer).toBeNull();
    // Owner ruling 2026-12-14: an empty chat always offers starter prompts.
    expect(b.suggestions).toEqual(["a"]);
    // Owner 2026-12-14: the greeting goes once the chat starts; the saved
    // message is everything after it.
    expect(b.text).toBe(
      "You're at 820 of 1,949 calories. Protein is behind at 42 of 120 g.",
    );
  });

  it("caps starter chips at three, like the full form", () => {
    const b = renderOpeningBrief(
      { ...base, suggestions: ["a", "b", "c", "d"] },
      "short",
    );
    expect(b.suggestions).toEqual(["a", "b", "c"]);
  });

  it("equals the full reminder form when a reminder is pending", () => {
    const input: BriefInput = { ...base, reminder: { type: "daily-checkin" } };
    expect(renderOpeningBrief(input, "short")).toEqual(
      renderOpeningBrief(input, "full"),
    );
  });
});

describe("reminder form", () => {
  it("asks about a commitment with curiosity, not accountability", () => {
    const b = full({
      reminder: {
        type: "commitment",
        notebookEntryId: 7,
        label: "pumpkin seeds on your salad",
      },
      tonightPlan: "Lentil stew",
    });
    expect(b.reminder).toEqual({
      type: "commitment",
      lead: "You were going to try pumpkin seeds on your salad. How's that going?",
      actions: [
        { label: "Going well", kind: "send", message: "It's going well" },
        { label: "Sort of", kind: "send", message: "Sort of" },
        { label: "Not yet", kind: "send", message: "Not yet" },
        {
          label: "Drop it",
          kind: "drop",
          notebookEntryId: 7,
          message: "I want to drop it",
        },
      ],
    });
    expect(b.stats).toEqual([]);
    expect(b.pointer).toBeNull();
  });

  it("offers to log a missed meal for the time of day, with a way out", () => {
    const at = (localHour: number) =>
      full({ localHour, reminder: { type: "meal-log" } }).reminder;
    expect(at(13)).toEqual({
      type: "meal-log",
      lead: "Want to log lunch?",
      actions: [
        { label: "Log lunch", kind: "quick-log" },
        { label: "Not today", kind: "dismiss", reminderType: "meal-log" },
      ],
    });
    expect(at(8)?.lead).toBe("Want to log breakfast?");
    expect(at(18)?.actions[0].label).toBe("Log dinner");
    expect(at(22)?.actions[0].label).toBe("Log snack");
  });

  it("asks for the check-in", () => {
    expect(full({ reminder: { type: "daily-checkin" } }).reminder).toEqual({
      type: "daily-checkin",
      lead: "Time for your check-in.",
      actions: [
        { label: "How was my day?", kind: "send", message: "How was my day?" },
      ],
    });
  });

  it("orders the plain text lead, recap, without the greeting", () => {
    expect(full({ reminder: { type: "daily-checkin" } }).text).toBe(
      "Time for your check-in.\n\nYou're at 820 of 1,949 calories. Protein is behind at 42 of 120 g.",
    );
  });
});

describe("full text and chips", () => {
  it("joins recap and pointer with blank lines, without the greeting", () => {
    expect(full().text).toBe(
      "You're at 820 of 1,949 calories. Protein is behind at 42 of 120 g.\n\n78 g protein left today.",
    );
  });

  it("caps chips at three", () => {
    expect(full({ suggestions: ["a", "b", "c", "d"] }).suggestions).toEqual([
      "a",
      "b",
      "c",
    ]);
  });
});

describe("isOpeningBriefMessage", () => {
  it("recognises only the saved brief's metadata", () => {
    expect(isOpeningBriefMessage({ metadata: OPENING_BRIEF_METADATA })).toBe(
      true,
    );
    expect(isOpeningBriefMessage({ metadata: { kind: "other" } })).toBe(false);
    expect(isOpeningBriefMessage({ metadata: null })).toBe(false);
    expect(isOpeningBriefMessage({ metadata: "opening_brief" })).toBe(false);
  });

  it("still recognises a saved brief that carries its stat tiles", () => {
    const meta = openingBriefMetadata(full().stats);
    expect(isOpeningBriefMessage({ metadata: meta })).toBe(true);
  });
});

describe("openingBriefMetadata", () => {
  it("keeps the stat tiles the brief was shown with", () => {
    const brief = full({ tonightPlan: "Lentil stew" });
    expect(openingBriefMetadata(brief.stats)).toEqual({
      kind: "opening_brief",
      stats: [
        { value: "1,129", label: "Remaining" },
        { value: "78 g", label: "Protein to go" },
        { value: "Lentil stew", label: "Tonight" },
      ],
    });
  });

  it("is just the kind when the brief has no tiles", () => {
    expect(openingBriefMetadata([])).toEqual(OPENING_BRIEF_METADATA);
  });
});

describe("savedBriefStats", () => {
  it("reads back the tiles a saved brief row carries", () => {
    const stats = full().stats;
    expect(
      savedBriefStats({
        role: "assistant",
        metadata: openingBriefMetadata(stats),
      }),
    ).toEqual(stats);
  });

  it("is empty for a brief saved before the tiles were kept", () => {
    expect(
      savedBriefStats({ role: "assistant", metadata: OPENING_BRIEF_METADATA }),
    ).toEqual([]);
  });

  it("is empty for any other row", () => {
    const stats = [{ value: "1", label: "Remaining" }];
    expect(
      savedBriefStats({ role: "assistant", metadata: { kind: "x", stats } }),
    ).toEqual([]);
    expect(
      savedBriefStats({
        role: "user",
        metadata: { kind: "opening_brief", stats },
      }),
    ).toEqual([]);
    expect(savedBriefStats({ role: "assistant", metadata: null })).toEqual([]);
  });

  it("drops tiles of the wrong shape rather than trusting the jsonb", () => {
    expect(
      savedBriefStats({
        role: "assistant",
        metadata: {
          kind: "opening_brief",
          stats: [
            { value: 5, label: "Remaining" },
            { value: "x" },
            { value: "78 g", label: "Protein to go" },
          ],
        },
      }),
    ).toEqual([{ value: "78 g", label: "Protein to go" }]);
    expect(
      savedBriefStats({
        role: "assistant",
        metadata: { kind: "opening_brief", stats: "1,129" },
      }),
    ).toEqual([]);
  });

  it("shows at most three tiles", () => {
    const stats = Array.from({ length: 5 }, (_, i) => ({
      value: String(i),
      label: `L${i}`,
    }));
    expect(
      savedBriefStats({
        role: "assistant",
        metadata: { kind: "opening_brief", stats },
      }),
    ).toHaveLength(3);
  });
});
