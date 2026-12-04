import { describe, it, expect } from "vitest";
import {
  CARD_RECORD_OPENER,
  cutCardRecord,
  extractBlockFences,
  streamVisibleText,
  stripCitationMarkers,
} from "../coach-reply-text";

// Both fixtures are real saved replies from the 2026-11-24 coach chat audit
// (local messages 130378 and 130364).
const CHART_JSON =
  '[{"type":"inline_chart","chartType":"progress","title":"Protein today","data":[{"label":"Logged","value":0,"target":146}],"summary":"146g daily goal"},{"type":"quick_replies","options":[{"label":"Log breakfast","message":"Help me log my two scrambled eggs and whole-wheat toast"},{"label":"More snack ideas","message":"Suggest more quick plant-based high-protein snacks"}]}]';
const BAD_CLOSER_REPLY = `For an easy plant-based boost, try **edamame with lemon** this afternoon.\n\n\`\`\`coach_blocks\n${CHART_JSON}\n\`\`>\n`;
const CITE = "citememory_refs";
const CITE_REPLY = `plant-based yogurts vary. ${CITE}`;

describe("extractBlockFences", () => {
  it("reads the block array when the model closed the fence with ``>", () => {
    const { text, arrays, truncated } = extractBlockFences(BAD_CLOSER_REPLY);
    expect(text.trim()).toBe(
      "For an easy plant-based boost, try **edamame with lemon** this afternoon.",
    );
    expect(arrays).toEqual([CHART_JSON]);
    expect(truncated).toBe(false);
  });

  it("reads a well-formed fence and keeps the prose after it", () => {
    const { text, arrays } = extractBlockFences(
      'Before.\n```coach_blocks\n[{"a":1}]\n```\nAfter.',
    );
    expect(arrays).toEqual(['[{"a":1}]']);
    expect(text).toBe("Before.\n\nAfter.");
  });

  it("reads a fence with no closer at all", () => {
    const { text, arrays, truncated } = extractBlockFences(
      'Hi.\n```coach_blocks\n[{"a":1}]',
    );
    expect(arrays).toEqual(['[{"a":1}]']);
    expect(text.trim()).toBe("Hi.");
    expect(truncated).toBe(false);
  });

  it("is not fooled by brackets, quotes and backticks inside strings", () => {
    const json = '[{"t":"a ] b \\" c [ ``` d","n":[1,[2]]}]';
    const { arrays, text } = extractBlockFences(
      `X\n\`\`\`coach_blocks\n${json}\n\`\`\`\nY`,
    );
    expect(arrays).toEqual([json]);
    expect(text).toBe("X\n\nY");
  });

  it("reads two fences in one reply", () => {
    const { arrays, text } = extractBlockFences(
      'A\n```coach_blocks\n[{"a":1}]\n```\nB\n```coach_blocks\n[{"b":2}]\n```\nC',
    );
    expect(arrays).toEqual(['[{"a":1}]', '[{"b":2}]']);
    expect(text).toBe("A\n\nB\n\nC");
  });

  it("drops a fence cut off mid-array, with nothing after the opener kept", () => {
    const { text, arrays, truncated } = extractBlockFences(
      'Plan below.\n```coach_blocks\n[{"type":"meal_plan_card","title":"We',
    );
    expect(arrays).toEqual([]);
    expect(text.trim()).toBe("Plan below.");
    expect(truncated).toBe(true);
  });

  // Coach chat audit 2026-11-24, bundle C review: fence content after the
  // array leaked into the prose, and a fence with no array ate the rest of
  // the reply. A closing fence line before the next blank line ends a fence.
  it("drops what sits between the array and a later closing line", () => {
    const { text, arrays } = extractBlockFences(
      'Hi.\n```coach_blocks\n[{"a":1}]\n,{"x":1}]\n```\nBye.',
    );
    expect(arrays).toEqual(['[{"a":1}]']);
    expect(text).toBe("Hi.\n\nBye.");
  });

  it("drops a closing line that comes after long whitespace", () => {
    const { text } = extractBlockFences(
      `Hi.\n\`\`\`coach_blocks\n[{"a":1}]${" ".repeat(30)}\n\`\`\`\nBye.`,
    );
    expect(text).toBe("Hi.\n\nBye.");
  });

  it("reads a second array in the same fence as cards", () => {
    const { text, arrays } = extractBlockFences(
      'Hi.\n```coach_blocks\n[{"a":1}]\n[{"b":2}]\n```\nBye.',
    );
    expect(arrays).toEqual(['[{"a":1}]', '[{"b":2}]']);
    expect(text).toBe("Hi.\n\nBye.");
  });

  it("keeps the prose after a closed fence that holds no array", () => {
    for (const body of ["", '{"type":"a"}\n', "not json\n"]) {
      const { text, arrays, truncated } = extractBlockFences(
        `Hi.\n\`\`\`coach_blocks\n${body}\`\`\`\nBye.`,
      );
      expect(arrays).toEqual([]);
      expect(text).toBe("Hi.\n\nBye.");
      expect(truncated).toBe(false);
    }
  });

  // Review of e75a3c791: a prose line ending in inline code is not a closer.
  it("keeps a prose line that ends in inline code after an unclosed fence", () => {
    const { text, arrays } = extractBlockFences(
      'Hi.\n```coach_blocks\n[{"a":1}]\nUse `olive oil`\nBye.',
    );
    expect(arrays).toEqual(['[{"a":1}]']);
    expect(text).toBe("Hi.\n\nUse `olive oil`\nBye.");
  });

  // Review of a45335483: after a blank line a "[" starts prose, not a card.
  it("keeps a paragraph that starts with [ after an unclosed fence", () => {
    for (const para of [
      "[Note] keep going.",
      "[1] First step",
      "[ unclosed prose",
    ]) {
      const { text, arrays, truncated } = extractBlockFences(
        `Hi.\n\`\`\`coach_blocks\n[{"a":1}]\n\n${para}`,
      );
      expect(arrays).toEqual(['[{"a":1}]']);
      expect(text).toBe(`Hi.\n\n\n${para}`);
      expect(truncated).toBe(false);
    }
  });

  it("keeps prose after an unclosed fence once a blank line separates it", () => {
    const { text, arrays } = extractBlockFences(
      'Hi.\n```coach_blocks\n[{"a":1}]\n\nMore advice here.',
    );
    expect(arrays).toEqual(['[{"a":1}]']);
    expect(text).toBe("Hi.\n\n\nMore advice here.");
  });

  it("returns text with no fence unchanged, however long", () => {
    const long = "word ".repeat(5000);
    expect(extractBlockFences(long).text).toBe(long);
  });

  it("finds a fence that starts past 16,000 characters", () => {
    const { arrays, text } = extractBlockFences(
      `${"x".repeat(17_000)}\n\`\`\`coach_blocks\n[{"a":1}]\n\`\`\``,
    );
    expect(arrays).toEqual(['[{"a":1}]']);
    expect(text.trim()).toHaveLength(17_000);
  });
});

describe("stripCitationMarkers", () => {
  it("removes the model's own citation markup", () => {
    expect(stripCitationMarkers(CITE_REPLY)).toBe("plant-based yogurts vary. ");
  });

  it("removes an opener with no closer without eating the text after it", () => {
    expect(stripCitationMarkers("a cite and the rest stays")).toBe(
      "a cite and the rest stays",
    );
  });

  // The safety screen reads the raw reply, where the span splits the number.
  // Removing the span must not join the halves into text nobody screened.
  it("leaves a space where a span sat between two characters", () => {
    expect(stripCitationMarkers("eat 5\uE200cite\uE20100 calories")).toBe(
      "eat 5 00 calories",
    );
    expect(stripCitationMarkers("eat 5\uE20200 calories")).toBe(
      "eat 5 00 calories",
    );
  });

  it("leaves ordinary text, emoji and accents alone", () => {
    const s = "Café 🥑 — 20 g protein [1]";
    expect(stripCitationMarkers(s)).toBe(s);
  });
});

describe("streamVisibleText", () => {
  /** What a client would have shown after each chunk boundary. */
  function shownAtEveryCut(raw: string): string[] {
    const out: string[] = [];
    for (let i = 0; i <= raw.length; i++) {
      out.push(streamVisibleText(raw.slice(0, i)));
    }
    return out;
  }

  it("never shows any part of the block fence, at any cut", () => {
    for (const shown of shownAtEveryCut(BAD_CLOSER_REPLY)) {
      expect(shown).not.toContain("`");
      expect(shown).not.toContain("coach_blocks");
      expect(shown).not.toContain("inline_chart");
    }
  });

  it("never shows any part of a citation marker, at any cut", () => {
    for (const shown of shownAtEveryCut(`${CITE_REPLY} More text.`)) {
      expect(shown).not.toMatch(/[-]/);
      expect(shown).not.toContain("memory_refs");
    }
    expect(streamVisibleText(`${CITE_REPLY} More text.`)).toBe(
      "plant-based yogurts vary.  More text.",
    );
  });

  // Malformed fences (bundle C review): at no cut may fence content show, and
  // the finished text must equal the saved text.
  const MALFORMED = [
    'Hi.\n```coach_blocks\n[{"a":1}]\n,{"x":1}]\n```\nBye.',
    'Hi.\n```coach_blocks\n[{"a":1}]\n[{"b":2}]\n```\nBye.',
    'Hi.\n```coach_blocks\n{"type":"a"}\n```\nBye.',
    "Hi.\n```coach_blocks\n```\nBye.",
    `Hi.\n\`\`\`coach_blocks\n[{"a":1}]${" ".repeat(30)}\n\`\`\`\nBye.`,
  ];

  it("never shows content of a malformed fence, at any cut", () => {
    for (const raw of MALFORMED) {
      for (const shown of shownAtEveryCut(raw)) {
        expect(shown).not.toContain("`");
        expect(shown).not.toContain('"');
      }
      expect(streamVisibleText(raw, { finished: true })).toBe("Hi.\n\nBye.");
    }
  });

  it("only ever grows: each cut's text starts with the cut before it", () => {
    for (const raw of [
      BAD_CLOSER_REPLY,
      `${CITE_REPLY} More text.`,
      "Use `olive oil` here. Done.",
      ...MALFORMED,
      'Hi.\n```coach_blocks\n[{"a":1}]\n\nMore advice here.',
    ]) {
      const shown = shownAtEveryCut(raw);
      for (let i = 1; i < shown.length; i++) {
        expect(shown[i].startsWith(shown[i - 1])).toBe(true);
      }
    }
  });

  it("shows the prose after a finished fence, as the saved text does", () => {
    const raw = 'Before.\n```coach_blocks\n[{"a":1}]\n```\nAfter.';
    expect(streamVisibleText(raw)).toBe(extractBlockFences(raw).text);
    const shown = shownAtEveryCut(raw);
    for (let i = 1; i < shown.length; i++) {
      expect(shown[i].startsWith(shown[i - 1])).toBe(true);
    }
    for (const s of shown) expect(s).not.toContain("`");
  });

  it("does not hide the rest of the reply behind a citation span that runs long", () => {
    const long = `a \uE200${"x".repeat(250)}\uE201 tail text`;
    expect(streamVisibleText(long)).toBe(stripCitationMarkers(long));
    const open = `a \uE200${"x".repeat(250)} tail text`;
    expect(streamVisibleText(open)).toBe(stripCitationMarkers(open));
    for (const raw of [long, open]) {
      const shown = shownAtEveryCut(raw);
      for (let i = 1; i < shown.length; i++) {
        expect(shown[i].startsWith(shown[i - 1])).toBe(true);
      }
    }
  });

  it("shows plain prose in full", () => {
    expect(streamVisibleText("Two eggs have about 12 g protein.")).toBe(
      "Two eggs have about 12 g protein.",
    );
  });

  // Coach chat audit 2026-11-24: a tail held back mid-stream must come out
  // once the reply is finished, so the shown text equals the saved text.
  describe("finished reply", () => {
    const finishedCases = [
      "Eggs are fine. see your notes",
      "Use olive oil `",
      'Before.\n```coach_blocks\n[{"a":1}]\n```\nAfter.',
      `${CITE_REPLY} More text.`,
      'Try this ```coach_blocks\n[{"a":',
    ];

    it("equals the saved text before trimming", () => {
      for (const raw of finishedCases) {
        expect(streamVisibleText(raw, { finished: true })).toBe(
          stripCitationMarkers(extractBlockFences(raw).text),
        );
      }
    });

    it("starts with what was shown mid-stream", () => {
      for (const raw of finishedCases) {
        for (let i = 0; i <= raw.length; i++) {
          expect(
            streamVisibleText(raw, { finished: true }).startsWith(
              streamVisibleText(raw.slice(0, i)),
            ),
          ).toBe(true);
        }
      }
    });
  });
});

describe("cutCardRecord (a card record the model copied)", () => {
  const HEAD = `${CARD_RECORD_OPENER}. x]`;

  it("cuts a record at the end of the reply", () => {
    expect(
      cutCardRecord(`Done.\n\n${HEAD}\n- Card (food, saved): 2 eggs`, {
        finished: true,
      }),
    ).toBe("Done.\n\n");
  });

  it("cuts a record in the middle and keeps the blank line after it", () => {
    expect(cutCardRecord(`A.\n${HEAD}\n- one\n\nB.`, { finished: true })).toBe(
      "A.\n\nB.",
    );
  });

  it("cuts every record", () => {
    expect(
      cutCardRecord(`A.\n${HEAD}\n- one\nB.\n${HEAD}\n- two\nC.`, {
        finished: true,
      }),
    ).toBe("A.\nB.\nC.");
  });

  it("leaves ordinary brackets and lists alone", () => {
    const text = "Try [this] one:\n- eggs\n- toast [2 slices]";
    expect(cutCardRecord(text, { finished: true })).toBe(text);
    expect(cutCardRecord(text)).toBe(text);
  });

  it("a finished reply that ends in '[' keeps it", () => {
    expect(cutCardRecord("Options [", { finished: true })).toBe("Options [");
    expect(streamVisibleText("Options [", { finished: true })).toBe(
      "Options [",
    );
  });

  it("while streaming, the shown text only grows and never shows the record", () => {
    const raw = `Sure.\n${HEAD}\n- Card (food, saved): 2 eggs\n- Suggestions: 1. A\n\nNext.`;
    let shown = "";
    for (let i = 1; i <= raw.length; i++) {
      const now = streamVisibleText(raw.slice(0, i));
      expect(now.startsWith(shown)).toBe(true);
      expect(now).not.toContain("[C");
      expect(now).not.toContain("Card (");
      shown = now;
    }
    const final = streamVisibleText(raw, { finished: true });
    expect(final.startsWith(shown)).toBe(true);
    expect(final).toBe("Sure.\n\nNext.");
  });

  it("while streaming, a list after the record's last line is shown once it is clearly not a record line", () => {
    const raw = `A.\n${HEAD}\n- one\n-not a record line`;
    expect(streamVisibleText(raw)).toBe("A.\n-not a record line");
    // "-" alone could still become "- ": held back.
    expect(streamVisibleText(`A.\n${HEAD}\n- one\n-`)).toBe("A.\n");
  });
});
