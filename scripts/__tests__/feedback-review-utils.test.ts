import { describe, it, expect } from "vitest";

import {
  isLocalDatabaseUrl,
  parseFeedbackReviewArgs,
  shapeFeedbackReviewRow,
} from "../feedback-review-utils";

describe("isLocalDatabaseUrl", () => {
  it.each([
    "postgresql://localhost/nutricam",
    "postgres://user:pw@127.0.0.1:5432/nutricam",
    "postgresql://[::1]:5432/db",
    "postgresql:///nutricam?host=/tmp",
  ])("%s is local", (url) => {
    expect(isLocalDatabaseUrl(url, {})).toBe(true);
  });

  it.each([
    "postgresql://user:pw@roundhouse.proxy.rlwy.net:41234/railway",
    "postgresql://user:pw@postgres.railway.internal:5432/railway",
    "postgresql://localhost.evil.example/db",
    "not a url",
    "",
    // pg takes ?host= over the URL's hostname, so the query decides.
    "postgres://u:p@localhost/db?host=evil.example.com",
    "postgres:///db?host=evil.example.com",
    "postgres:///db?host=/tmp,evil.example.com",
    "postgres://localhost/db?hostaddr=203.0.113.7",
  ])("%s is not local", (url) => {
    expect(isLocalDatabaseUrl(url, {})).toBe(false);
  });

  it("a URL with no host goes where PGHOST points", () => {
    const url = "postgresql:///railway";
    expect(isLocalDatabaseUrl(url, {})).toBe(true);
    expect(isLocalDatabaseUrl(url, { PGHOST: "/var/run/postgresql" })).toBe(
      true,
    );
    expect(
      isLocalDatabaseUrl(url, { PGHOST: "roundhouse.proxy.rlwy.net" }),
    ).toBe(false);
    // A host in the URL wins over PGHOST, as it does in pg.
    expect(
      isLocalDatabaseUrl("postgresql://localhost/db", {
        PGHOST: "roundhouse.proxy.rlwy.net",
      }),
    ).toBe(true);
  });
});

describe("parseFeedbackReviewArgs", () => {
  it("defaults to the last 7 days, 50 replies, 6 earlier messages", () => {
    expect(parseFeedbackReviewArgs([])).toEqual({
      days: 7,
      limit: 50,
      context: 6,
      allowProd: false,
    });
  });

  it("reads each flag", () => {
    expect(
      parseFeedbackReviewArgs([
        "--days",
        "14",
        "--limit",
        "10",
        "--context",
        "3",
        "--allow-prod",
      ]),
    ).toEqual({ days: 14, limit: 10, context: 3, allowProd: true });
  });

  it.each([
    [["--days", "0"]],
    [["--days", "abc"]],
    [["--limit", "-1"]],
    [["--context", "999"]],
    [["--days"]],
    [["--bogus"]],
  ])("refuses %j", (argv) => {
    expect(() => parseFeedbackReviewArgs(argv)).toThrow();
  });
});

describe("shapeFeedbackReviewRow", () => {
  const at = "2026-12-18T22:00:00.000Z";
  const reply = {
    id: 40,
    conversationId: 3,
    content: "Try a shrimp salad.",
    createdAt: new Date("2026-12-18T21:59:00Z"),
    metadata: {
      blocks: [],
      feedback: { rating: "down", reason: "ignored_my_profile", at },
      ai: { requestId: "r1", calls: [{ model: "m" }], totalCostUsd: 0.001 },
    },
  };
  const earlier = [
    { id: 39, role: "user", content: "Seafood lunch?" },
    { id: 38, role: "assistant", content: "Hi!" },
  ];

  it("keeps the rating, the AI call record, the reply and the messages before it, oldest first", () => {
    expect(shapeFeedbackReviewRow(reply, earlier)).toEqual({
      messageId: 40,
      conversationId: 3,
      createdAt: "2026-12-18T21:59:00.000Z",
      feedback: { rating: "down", reason: "ignored_my_profile", at },
      ai: { requestId: "r1", calls: [{ model: "m" }], totalCostUsd: 0.001 },
      reply: "Try a shrimp salad.",
      before: [
        { id: 38, role: "assistant", content: "Hi!" },
        { id: 39, role: "user", content: "Seafood lunch?" },
      ],
    });
  });

  it("leaves ai null on a reply saved without one", () => {
    const row = shapeFeedbackReviewRow(
      { ...reply, metadata: { feedback: reply.metadata.feedback } },
      [],
    );
    expect(row.ai).toBeNull();
  });
});
