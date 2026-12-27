import { splitLead } from "../message-text-utils";

const CASES: [name: string, text: string, lead: string, rest: string][] = [
  ["two sentences", "Good choice. Add rice.", "Good choice.", "Add rice."],
  [
    "a decimal",
    "Use 1.5 cups of oats. Stir.",
    "Use 1.5 cups of oats.",
    "Stir.",
  ],
  [
    "a shortened word",
    "Try a grain, e.g. rice. It keeps.",
    "Try a grain, e.g. rice.",
    "It keeps.",
  ],
  [
    "a shortened word before a capital",
    "Try a cereal, e.g. Weetabix. It keeps.",
    "Try a cereal, e.g. Weetabix.",
    "It keeps.",
  ],
  [
    "the most of something",
    "Aim for max. 2 cups a day. Then rest.",
    "Aim for max. 2 cups a day.",
    "Then rest.",
  ],
  [
    "the least of something",
    "Cook for min. 10 minutes. Then rest.",
    "Cook for min. 10 minutes.",
    "Then rest.",
  ],
  ["minutes", "Cook for 30 min. Then rest.", "Cook for 30 min.", "Then rest."],
  ["a title", "Dr. Smith is right. Eat.", "Dr. Smith is right.", "Eat."],
  [
    "a time of day",
    "You ate at 7 p.m. today. Nice.",
    "You ate at 7 p.m. today.",
    "Nice.",
  ],
  [
    "bold across a full stop",
    "**Eat now. Then rest.** Later, walk.",
    "**Eat now. Then rest.**",
    "Later, walk.",
  ],
  [
    "italics across a full stop",
    "*Eat now. Then rest.* Later, walk.",
    "*Eat now. Then rest.*",
    "Later, walk.",
  ],
  [
    "a link across a full stop",
    "See [Rice. The basics](https://x.test/a). Then cook.",
    "See [Rice. The basics](https://x.test/a).",
    "Then cook.",
  ],
  ["quotes", 'Say "enough." Then stop.', 'Say "enough."', "Then stop."],
  ["a question", "Hungry? Have an egg!", "Hungry?", "Have an egg!"],
  ["bold after it", "Good. **Rice** next.", "Good.", "**Rice** next."],
  ["bullets", "- Eggs\n- Rice", "", "- Eggs\n- Rice"],
  [
    "steps on the same line",
    "Two ways. 1. Oats 2. Eggs",
    "Two ways. 1. Oats 2. Eggs",
    "",
  ],
  [
    "a dash on the same line",
    "Sure! - Oats are good.\nEat.",
    "Sure! - Oats are good.",
    "Eat.",
  ],
  ["a number after it", "Good. 2 cups will do.", "Good.", "2 cups will do."],
  ["steps", "1. Boil it. Stir.\n2. Eat", "", "1. Boil it. Stir.\n2. Eat"],
  ["a heading", "## Dinner\nRice.", "", "## Dinner\nRice."],
  [
    "a line that leads into a list",
    "Two ideas:\n- Eggs",
    "Two ideas:",
    "- Eggs",
  ],
  ["paragraphs", "Rice it is\n\nBoil it.", "Rice it is", "Boil it."],
  ["one sentence", "Still going", "Still going", ""],
  [
    "a second sentence that opens with an amount",
    "Here you go. 1.5 cups of rice is plenty.",
    "Here you go.",
    "1.5 cups of rice is plenty.",
  ],
  ["nothing", "", "", ""],
];

describe("splitLead", () => {
  it.each(CASES)("%s", (_name, text, lead, rest) => {
    expect(splitLead(text)).toEqual({ lead, rest });
  });

  it.each(CASES)(
    "%s: the first sentence stays as it is while the rest arrives",
    (_name, text, lead) => {
      for (let end = 1; end <= text.length; end++) {
        const part = splitLead(text.slice(0, end));
        if (part.rest) expect([end, part.lead]).toEqual([end, lead]);
      }
    },
  );

  it("leaves out a picture, which the chat doesn't draw", () => {
    expect(splitLead("![bowl](https://x.test/b.jpg)\nRice. Boil it.")).toEqual({
      lead: "Rice.",
      rest: "Boil it.",
    });
  });
});
