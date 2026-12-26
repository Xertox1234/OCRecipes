import {
  AI_LOOKED_UP_KINDS,
  AI_SEND_OCCASIONS,
  AI_SENT_KINDS,
} from "@shared/lib/ai-sends";
import { AI_RECIPIENTS } from "@shared/lib/ai-sharing";
import { type AiSendEntry, aiSendEntrySchema } from "@shared/schemas/ai-sends";

import {
  OCCASION_WORDS,
  companiesOf,
  companyRole,
  entryLabel,
  isByApp,
  entrySummary,
  entryWhen,
  lookedUpLines,
  sendRows,
  sentLines,
} from "../ai-sends-utils";

const entry = (over: Partial<AiSendEntry> = {}): AiSendEntry => ({
  id: 1,
  occasion: "coach",
  sent: ["message"],
  lookedUp: [],
  companies: ["OpenRouter"],
  messageId: null,
  createdAt: "2026-12-26T01:42:00.000Z",
  ...over,
});
const TZ = "America/Phoenix";
const NOW = new Date("2026-12-26T03:00:00.000Z"); // Dec 25, 8 PM in Phoenix

describe("the words of an entry", () => {
  it("has words for every name the server can send, and for one it can't know", () => {
    for (const occasion of [...AI_SEND_OCCASIONS, "other"] as const)
      expect(OCCASION_WORDS[occasion].title).toBeTruthy();
    const sent = [...AI_SENT_KINDS, "other"] as const;
    expect(sentLines([...sent])).toHaveLength(sent.length);
    const found = [...AI_LOOKED_UP_KINDS, "other"] as const;
    expect(lookedUpLines([...found])).toHaveLength(found.length);
    for (const line of [...sentLines([...sent]), ...lookedUpLines([...found])])
      expect(line.trim()).toMatch(/^[A-Z]/);
  });

  it("sums up what was sent and looked up, and counts what it leaves out", () => {
    expect(entrySummary(entry())).toBe("Message");
    expect(
      entrySummary(
        entry({ sent: ["message", "goals"], lookedUp: ["groceries"] }),
      ),
    ).toBe("Message, goals, grocery lists");
    expect(
      entrySummary(
        entry({
          sent: ["message", "earlier_messages", "goals", "allergies", "diet"],
          lookedUp: ["pantry"],
        }),
      ),
    ).toBe("Message, earlier messages, goals, allergies + 2 more");
  });

  it("names a kind once when it was sent and looked up", () => {
    expect(
      entrySummary(entry({ sent: ["message", "goals"], lookedUp: ["goals"] })),
    ).toBe("Message, goals");
  });

  it("reads a row out with the app's mark, the day's time and what was in it", () => {
    expect(
      entryLabel(
        entry({ occasion: "weekly_report", sent: ["food_totals"] }),
        TZ,
      ),
    ).toMatch(
      /^Your weekly report\. Sent by the app\. 6:42\sPM\. A week's food totals$/,
    );
    expect(entryLabel(entry(), TZ)).not.toContain("Sent by the app");
  });

  it("says what a company did, and nothing about one it doesn't know", () => {
    for (const { name, role } of AI_RECIPIENTS)
      expect(companyRole(name)).toBe(role);
    expect(companyRole("Someone New")).toBeNull();
  });
});

describe("an entry of several requests", () => {
  // Merging them, the database gives the names back in any order.
  const merged = aiSendEntrySchema.parse({
    ...entry(),
    sent: ["allergies", "newer_name", "goals", "message"],
    lookedUp: ["pantry", "food_log"],
    companies: ["Someone New", "OpenRouter"],
  });

  it("lists what was sent in the same order every time", () => {
    expect(merged.sent).toEqual(["message", "goals", "allergies", "other"]);
    expect(merged.lookedUp).toEqual(["food_log", "pantry"]);
    expect(companiesOf(merged)).toEqual(["OpenRouter", "Someone New"]);
  });
});

describe("who started it", () => {
  it("is the user for a cookbook cover, and the app for a recipe picture", () => {
    const cover = entry({ occasion: "picture", sent: ["cookbook", "request"] });
    expect(isByApp(cover)).toBe(false);
    expect(entryLabel(cover, TZ)).toMatch(/^You asked for a cookbook cover\. /);
    expect(entryLabel(cover, TZ)).not.toContain("Sent by the app");
    expect(isByApp(entry({ occasion: "picture", sent: ["recipe"] }))).toBe(
      true,
    );
    expect(isByApp(entry())).toBe(false);
  });
});

describe("the days", () => {
  it("puts entries under the phone's days, and marks each day's ends", () => {
    const rows = sendRows(
      [
        entry({ id: 4 }),
        entry({ id: 3, createdAt: "2026-12-25T19:00:00.000Z" }),
        // Dec 25 in UTC, still the 24th in Phoenix.
        entry({ id: 2, createdAt: "2026-12-25T05:00:00.000Z" }),
        entry({ id: 1, createdAt: "2026-12-20T19:00:00.000Z" }),
      ],
      NOW,
      TZ,
    );
    expect(
      rows.map((r) =>
        r.type === "day" ? r.label : [r.entry.id, r.first, r.last],
      ),
    ).toEqual([
      "Today",
      [4, true, false],
      [3, false, true],
      "Yesterday",
      [2, true, true],
      "Sunday, December 20",
      [1, true, true],
    ]);
  });

  it("says when one entry was", () => {
    expect(entryWhen(entry().createdAt, NOW, TZ)).toMatch(/^Today, 6:42\sPM$/);
  });
});
