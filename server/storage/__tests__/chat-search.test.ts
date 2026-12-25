import {
  describe,
  it,
  expect,
  beforeEach,
  afterEach,
  afterAll,
  vi,
} from "vitest";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import {
  setupTestTransaction,
  rollbackTestTransaction,
  closeTestPool,
  createTestUser,
  getTestTx,
} from "../../../test/db-test-utils";
import type * as schema from "@shared/schema";
import {
  chatConversations,
  chatMessages,
  chatSearchLines,
  coachWriteCards,
} from "@shared/schema";
import type { ChatSearchKind } from "@shared/constants/chat-search";
import { OFFER_TEXT } from "@shared/lib/finder-fallback-text";
import { searchWords } from "@shared/lib/chat-search";
import { shownText } from "../../lib/chat-search-text";
import { finderBlockSchema } from "@shared/schemas/recipe-finder";
import { chatSearchResponseSchema } from "@shared/schemas/chat-search";

vi.mock("../../db", () => ({
  get db() {
    return getTestTx();
  },
}));

const { findInCoachChat, searchCoachChat } = await import("../chat-search");

let tx: NodePgDatabase<typeof schema>;
let user: schema.User;
let chatId: number;
let clock: number;

async function chat(owner = user, type: "coach" | "recipe" = "coach") {
  const [c] = await tx
    .insert(chatConversations)
    .values({ userId: owner.id, title: "c", type })
    .returning();
  return c.id;
}

/** A message, each a minute after the last. */
async function say(
  content: string,
  over: Partial<typeof chatMessages.$inferInsert> = {},
) {
  const [m] = await tx
    .insert(chatMessages)
    .values({
      conversationId: chatId,
      role: "assistant",
      content,
      createdAt: new Date((clock += 60_000)),
      ...over,
    })
    .returning();
  return m.id;
}
const line = (
  messageId: number,
  kind: ChatSearchKind,
  text: string,
  over: Partial<typeof chatSearchLines.$inferInsert> = {},
) => tx.insert(chatSearchLines).values({ messageId, kind, text, ...over });

const find = async (
  typed: string,
  over: { kinds?: ChatSearchKind[]; before?: number } = {},
) =>
  chatSearchResponseSchema.parse(
    await searchCoachChat(user.id, {
      words: searchWords(typed),
      kinds: [],
      ...over,
    }),
  );
const ids = async (...args: Parameters<typeof find>) =>
  (await find(...args)).results.map((r) => r.messageId);

describe("searchCoachChat", () => {
  beforeEach(async () => {
    tx = await setupTestTransaction();
    user = await createTestUser(tx);
    chatId = await chat();
    clock = Date.UTC(2026, 11, 1);
  });
  afterEach(rollbackTestTransaction);
  afterAll(closeTestPool);

  it("finds messages with every word, in any order and case, newest first", async () => {
    const asked = await say("Is chicken soup OK?", { role: "user" });
    const told = await say("**Soup** with Chicken is fine");
    await say("Chicken with rice");
    const { results } = await find("CHICKEN soup");
    expect(results.map((r) => [r.messageId, r.role, r.text])).toEqual([
      [told, "assistant", "Soup with Chicken is fine"],
      [asked, "user", "Is chicken soup OK?"],
    ]);
  });

  it("finds a message once, with the card names that have the words", async () => {
    const id = await say("Here is your day");
    await line(id, "meals", "Chicken soup");
    await line(id, "photos", "Chicken soup");
    await line(id, "plans", "Soup, chicken style");
    await line(id, "meals", "Chicken wrap");
    expect((await find("chicken soup")).results).toMatchObject([
      {
        messageId: id,
        text: null,
        lines: [
          { kind: "meals", text: "Chicken soup" },
          { kind: "plans", text: "Soup, chicken style" },
        ],
      },
    ]);
  });

  it("needs all the words in one place", async () => {
    const id = await say("Chicken tonight");
    await line(id, "meals", "Soup");
    expect(await ids("chicken soup")).toEqual([]);
  });

  it("looks only at the kinds picked, and then not at what was said", async () => {
    const said = await say("Soup is good");
    const meal = await say("Logged");
    await line(meal, "meals", "Soup");
    const photo = await say("Read");
    await line(photo, "photos", "Soup");
    expect(await ids("soup")).toEqual([photo, meal, said]);
    expect(await ids("soup", { kinds: ["meals"] })).toEqual([meal]);
    expect(await ids("soup", { kinds: ["meals", "photos"] })).toEqual([
      photo,
      meal,
    ]);
  });

  it("takes signs as plain characters, and either apostrophe", async () => {
    await say("50 percent of a bean");
    const sale = await say("50% of a_bean");
    const back = await say("one\\two");
    const moms = await say("Mom's stew");
    expect(await ids("50% a_bean")).toEqual([sale]);
    expect(await ids("one\\two")).toEqual([back]);
    expect(await ids("mom’s")).toEqual([moms]);
  });

  it("finds a word that is only partly bold, as it is shown", async () => {
    const soup = await say("Try a **dairy**-free soup with *30*g protein");
    expect(await ids("dairy-free")).toEqual([soup]);
    expect(await ids("30g")).toEqual([soup]);
    const typed = await say("2*3 eggs", { role: "user" });
    expect(await ids("2*3")).toEqual([typed]);
    expect(await ids("23")).toEqual([]);
  });

  it.each([
    "Try [dairy](https://x.co/a)-free soup",
    "Try dairy[-free](https://x.co/a) soup",
    "Try **[dairy](https://x.co/a)**-free soup",
    "Try [**dairy**](https://x.co/a)-free soup",
    "Try dairy![a](https://x.co/a.png)-free soup",
    "- *dairy*![a](b)[-fr](c)**ee** soup",
  ])("finds a word that markup splits, as it is shown: %s", async (content) => {
    expect(shownText({ role: "assistant", content, metadata: null })).toContain(
      "dairy-free",
    );
    const reply = await say(content);
    expect(await ids("dairy-free")).toEqual([reply]);
  });

  it("takes a link the user typed as typed", async () => {
    const typed = await say("Is [this](https://x.co/dal)-ish OK?", {
      role: "user",
    });
    expect(await ids("x.co/dal")).toEqual([typed]);
    expect(await ids("this-ish")).toEqual([]);
  });

  it("takes nothing but an apostrophe for an apostrophe, on a card too", async () => {
    const salad = await say("Chef salad");
    await line(salad, "meals", "Chef salad");
    const chefs = await say("Card");
    await line(chefs, "meals", "Chef’s salad");
    expect(await ids("chef's")).toEqual([chefs]);
  });

  it("reads only the user's own Coach chats", async () => {
    const other = await createTestUser(tx);
    for (const conversationId of [
      await chat(other),
      await chat(user, "recipe"),
    ]) {
      const id = await say("Soup", { conversationId });
      await line(id, "meals", "Soup");
    }
    await say("Soup", { role: "system" });
    const older = await say("Soup", { conversationId: await chat() });
    expect(await ids("soup")).toEqual([older]);
  });

  it("leaves out what the chat doesn't show", async () => {
    await say("Sent a photo", { role: "user" });
    await say("Scanned a barcode", { role: "user" });
    await say('Here\n```coach_blocks\n[{"type":"photo barcode"}]\n```');
    expect(await ids("photo")).toEqual([]);
    expect(await ids("barcode")).toEqual([]);
  });

  it("finds the Coach's own words before a recipe offer, not the offer's", async () => {
    const offer = finderBlockSchema.parse({
      type: "recipe_offer",
      flow: {
        flowId: "00000000-0000-4000-8000-000000000000",
        stage: "offer",
        request: "stew",
        query: { q: "stew" },
        round: 0,
        shownIds: [],
      },
    });
    const metadata = { blocks: [offer] };
    const id = await say(`Stew keeps well.\n\n${OFFER_TEXT}`, { metadata });
    expect(await ids("stew keeps")).toEqual([id]);
    expect((await find("keeps")).results[0].text).toBe("Stew keeps well.");
    expect(await ids("similar")).toEqual([]);
    // Hidden matches never cut a page short.
    const old = await say("Something similar", {
      createdAt: new Date(Date.UTC(2026, 10, 1)),
    });
    for (let i = 0; i < 65; i++) await say(OFFER_TEXT, { metadata });
    expect(await find("similar")).toMatchObject({
      results: [{ messageId: old }],
      hasMore: false,
    });
  });

  describe("names on a save card", () => {
    const save = async (
      kind: "food" | "plan",
      status: "live" | "saved" | "replaced" | "expired",
      payload: Record<string, unknown>,
      edits: Record<string, unknown> = {},
    ) => {
      const [card] = await tx
        .insert(coachWriteCards)
        .values({
          userId: user.id,
          conversationId: chatId,
          kind,
          status,
          payload,
          edits,
        })
        .returning();
      return card.id;
    };
    const soup = { items: [{ name: "Soup", count: 1 }] };

    it.each([
      ["saved", {}, true],
      ["saved", { counts: [2] }, true],
      ["saved", { counts: [0] }, false],
      ["live", {}, false],
      ["replaced", {}, false],
      ["expired", {}, false],
    ] as const)("a food on a %s card with %j", async (status, edits, there) => {
      const cardId = await save("food", status, soup, edits);
      const id = await say("Card");
      await line(id, "meals", "Soup", { cardId, cardRow: 0 });
      expect(await ids("soup")).toEqual(there ? [id] : []);
    });

    it.each([
      [{}, "Stew", true],
      [{}, "Curry", false],
      [{ chosen: [0] }, "Stew", false],
      [{ chosen: [0] }, "Curry", true],
      [{ chosen: [null] }, "Stew", true],
      [{ removed: [true] }, "Stew", false],
      [{ removed: [false] }, "Stew", true],
    ])("a planned dish with %j: %s", async (edits, name, there) => {
      const cardId = await save("plan", "expired", {}, edits);
      const id = await say("Card");
      await line(id, "plans", "Stew", { cardId, cardRow: 0 });
      await line(id, "plans", "Curry", { cardId, cardRow: 0, cardOption: 0 });
      expect(await ids(name)).toEqual(there ? [id] : []);
    });
  });

  it("gives 30 at a time, going on from a message, in the same millisecond too", async () => {
    const at = new Date(Date.UTC(2026, 11, 5));
    const all: number[] = [];
    for (let i = 0; i < 31; i++) all.push(await say("Soup", { createdAt: at }));
    all.reverse();
    const first = await find("soup");
    expect(first.hasMore).toBe(true);
    expect(first.results.map((r) => r.messageId)).toEqual(all.slice(0, 30));
    const next = await find("soup", { before: all[29] });
    expect(next.results.map((r) => r.messageId)).toEqual([all[30]]);
    expect(next.hasMore).toBe(false);
  });

  it("goes on from nobody else's message", async () => {
    const other = await createTestUser(tx);
    const mine = await say("Soup");
    const theirs = await say("Soup", { conversationId: await chat(other) });
    // As for a message deleted since: the ids alone say what is older.
    expect(await ids("soup", { before: theirs })).toEqual([mine]);
    expect(await ids("soup", { before: mine })).toEqual([]);
  });
});

describe("findInCoachChat, what the Coach's look back reads", () => {
  beforeEach(async () => {
    tx = await setupTestTransaction();
    user = await createTestUser(tx);
    chatId = await chat();
    clock = Date.UTC(2026, 11, 1);
  });
  afterEach(rollbackTestTransaction);
  afterAll(closeTestPool);

  /** The question itself, saved before the Coach looks. */
  const ask = (text = "What about soup?") => say(text, { role: "user" });
  const look = (
    typed: string,
    over: { from?: Date; until?: Date; limit?: number } = {},
  ) =>
    findInCoachChat(user.id, { words: searchWords(typed), limit: 10, ...over });

  it("finds what was said before the question, not the question", async () => {
    const mine = await ask("I like soup");
    const reply = await say("Soup it is");
    await ask();
    const { results, hasMore } = await look("soup");
    expect(results.map((r) => r.messageId)).toEqual([reply, mine]);
    expect(hasMore).toBe(false);
  });

  it("never returns a family member's planned meal", async () => {
    const id = await say("Here is the plan");
    await line(id, "plans", "Soup for Sam", { forFamily: true });
    await line(id, "plans", "Soup for you");
    const only = await say("And this");
    await line(only, "plans", "Soup two", { forFamily: true });
    await ask();
    // The person's own search still finds both.
    expect(await ids("soup two")).toEqual([only]);
    const { results } = await look("soup");
    expect(results.map((r) => [r.messageId, r.lines])).toEqual([
      [id, [{ kind: "plans", text: "Soup for you" }]],
    ]);
  });

  it("leaves food names to the food log, which knows what was deleted", async () => {
    const id = await say("Saved");
    await line(id, "meals", "Soup");
    await ask();
    expect((await look("soup")).results).toEqual([]);
  });

  it("reads a stretch of time, from its start up to its end", async () => {
    const at = (hour: number) => new Date(Date.UTC(2026, 11, 5, hour));
    await say("Early", { createdAt: at(5) });
    const first = await say("First", { createdAt: at(6) });
    const last = await say("Last", { createdAt: at(9) });
    await say("Late", { createdAt: at(10) });
    await ask();
    const { results } = await look("", { from: at(6), until: at(10) });
    expect(results.map((r) => r.messageId)).toEqual([last, first]);
    expect(results[1].text).toBe("First");
  });

  it("leaves out what the caller says to, by the whole message", async () => {
    const kept = await say("Soup tonight");
    await say(`Soup ${"and more ".repeat(80)} secret`);
    await ask();
    const { results } = await findInCoachChat(user.id, {
      words: ["soup"],
      limit: 10,
      leaveOut: (text) => text.includes("secret"),
    });
    expect(results.map((r) => r.messageId)).toEqual([kept]);
  });

  it("says when there is more", async () => {
    for (let i = 0; i < 3; i++) await say(`Soup ${i}`);
    await ask();
    const { results, hasMore } = await look("soup", { limit: 2 });
    expect(results.map((r) => r.text)).toEqual(["Soup 2", "Soup 1"]);
    expect(hasMore).toBe(true);
  });

  it("reads only the user's own Coach chats", async () => {
    const other = await createTestUser(tx);
    await say("Soup", { conversationId: await chat(other) });
    await say("Soup", { conversationId: await chat(user, "recipe") });
    await ask();
    expect((await look("soup")).results).toEqual([]);
  });
});
