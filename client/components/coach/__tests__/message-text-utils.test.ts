import { splitLead, withoutLogWords } from "../message-text-utils";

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

describe("withoutLogWords", () => {
  it.each([
    ["one paragraph goes whole", "I've logged two eggs. Tap **Undo**.", ""],
    ["also when it is worded otherwise", "Added two eggs.", ""],
    ["nothing", "", ""],
    [
      "what comes after stays",
      "Logged two eggs.\n\nThat's 600 today.\n\nTap Undo to change it.\n\nFor dinner:\n- Soup\n- Rice",
      "For dinner:\n- Soup\n- Rice",
    ],
    [
      "so does what stands between two of them",
      "Logged two eggs.\n\nFor dinner, try soup.\n\nTap Undo if that's wrong.",
      "For dinner, try soup.",
    ],
    [
      "a total goes wherever it stands",
      "Logged two eggs.\n\nTry soup.\n\nYou're at 600 so far.",
      "Try soup.",
    ],
    ...[
      "Boil it for 25 minutes in total.",
      "Aim for 30 g today.",
      "That soup takes 25 minutes.",
      "You have 3 lemons left.",
      "That's about 6 g per egg.",
      "That's a 25 minute soup.",
      "Your day 2 plan is ready.",
      "Your total cook time is 25 minutes.",
      "Great, that makes your soup 25 minutes.",
      "Now boil it for 25 minutes. You have 3 lemons left.",
    ].map((answer): [string, string, string] => [
      `a number is no total of the day: ${answer}`,
      `Logged two eggs.\n\n${answer}`,
      answer,
    ]),
    ...[
      "You’re at 600 calories.",
      "That brings you to 600 today.",
      "So far you've had 600.",
      "Your total is now 600.",
      "That leaves you 1,400 calories for today.",
      "You've had 600 calories today.",
      "You now have 1,400 kcal left today.",
      "Today’s total is 600.",
      "Total today: 1,450 kcal.",
      "Today you're at 600 of 2,000 calories.",
      "Your daily total is 1,450 kcal.",
      "That's 600 calories in total.",
      "That brings your total to 600 calories today.",
      "That puts your day at 600 calories.",
      "You are now at 600 calories.",
      "You’ve eaten 600 calories today.",
      "You have had 600 calories today.",
      "Your running total is 600.",
      "**Today’s total:** 1,450 kcal",
      "**Daily total:** 1,450 of 2,000 kcal.",
      "*You're at 600 calories.*",
      "Nice! That brings you to 600 today.",
      "Great, you're at 600 calories.",
      "Now you're at 600 calories.",
      "Good choice.\nYour total is now 600.",
      "- Total today: 1,450 kcal",
      "Here's your day so far. 1,200 of 2,000 kcal.",
      "So far today: breakfast and lunch. 1,200 kcal.",
      "That brings you to approx. 600 calories today.",
    ].map((total): [string, string, string] => [
      `the day's total goes: ${total}`,
      `Logged two eggs.\n\n${total}\n\nTry soup.`,
      "Try soup.",
    ]),
    ["what comes before too", "Try soup.\n\nI logged the eggs.", "Try soup."],
    [
      "not a word that only looks like it",
      "Eggs in.\n\nA blogged soup.",
      "A blogged soup.",
    ],
  ])("%s", (_name, text, left) => {
    expect(withoutLogWords(text)).toBe(left);
  });
});
