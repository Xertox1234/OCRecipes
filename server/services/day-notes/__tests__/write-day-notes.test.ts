// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createMockChatCompletion } from "../../../__tests__/factories";
import { aiChat } from "../../../lib/ai-client";
import { logger } from "../../../lib/logger";
import {
  getRequestContext,
  runForUser,
  setAiTurn,
} from "../../../lib/request-context";
import { storage } from "../../../storage";
import { writeDayNotes } from "../write-day-notes";

vi.mock("../../../lib/ai-client", () => ({ aiChat: vi.fn() }));
vi.mock("../../../storage", () => ({
  storage: {
    getEffectiveTierForUser: vi.fn(),
    getAiSharingStatus: vi.fn(),
    claimNextDayNote: vi.fn(),
    finishDayNote: vi.fn(),
  },
}));
vi.mock("../../../lib/logger", async (load) => {
  const real = await load<typeof import("../../../lib/logger")>();
  return {
    ...real,
    logger: { warn: vi.fn(), info: vi.fn(), error: vi.fn(), debug: vi.fn() },
  };
});

const NOW = new Date("2026-12-24T18:00:00Z");
const run = () => writeDayNotes("u1", { tz: "America/Phoenix", now: NOW });
const claim = (day: string, content = "Dinner ideas?") => ({
  day,
  messages: [
    { conversationId: 1, role: "user" as const, content },
    { conversationId: 1, role: "assistant" as const, content: "Lemon soup." },
  ],
});
const GRANTED = { allowed: true, answered: true, version: "2026-12-24" };

const note = (text: string | null) =>
  createMockChatCompletion(JSON.stringify({ note: text }));

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(storage.getEffectiveTierForUser).mockResolvedValue("premium");
  vi.mocked(storage.getAiSharingStatus).mockResolvedValue(GRANTED);
  vi.mocked(storage.claimNextDayNote).mockResolvedValue(null);
  vi.mocked(aiChat).mockResolvedValue(note("You liked the lemon soup."));
});

describe("writeDayNotes", () => {
  it("writes up to three days, each as its own entry in the send log", async () => {
    vi.mocked(storage.claimNextDayNote).mockImplementation(async () =>
      claim(`2026-12-2${3 - vi.mocked(aiChat).mock.calls.length}`),
    );
    const contexts: ReturnType<typeof getRequestContext>[] = [];
    vi.mocked(aiChat).mockImplementation(async () => {
      contexts.push(getRequestContext());
      return note("You liked the lemon soup.");
    });

    await runForUser("u1", async () => {
      setAiTurn("coach");
      await run();
    });

    expect(vi.mocked(storage.finishDayNote).mock.calls).toEqual([
      ["u1", "2026-12-23", "You liked the lemon soup."],
      ["u1", "2026-12-22", "You liked the lemon soup."],
      ["u1", "2026-12-21", "You liked the lemon soup."],
    ]);
    expect(new Set(contexts.map((c) => c?.aiEventId)).size).toBe(3);
    for (const c of contexts) {
      expect(c?.userId).toBe("u1");
      expect(c?.aiTurn).toBeUndefined();
    }
  });

  it.each([
    [
      "without Pro",
      () =>
        vi.mocked(storage.getEffectiveTierForUser).mockResolvedValue("free"),
    ],
    [
      "without the AI permission",
      () =>
        vi
          .mocked(storage.getAiSharingStatus)
          .mockResolvedValue({ allowed: false, answered: true, version: null }),
    ],
    [
      "with a yes to a list that didn't name the notes",
      () =>
        vi
          .mocked(storage.getAiSharingStatus)
          .mockResolvedValue({ ...GRANTED, version: "2026-12-06.2" }),
    ],
  ])("claims nothing %s", async (_, given) => {
    given();
    vi.mocked(storage.claimNextDayNote).mockResolvedValue(claim("2026-12-23"));
    await run();
    expect(storage.claimNextDayNote).not.toHaveBeenCalled();
    expect(aiChat).not.toHaveBeenCalled();
  });

  it("keeps no words when the permission ends while the AI writes", async () => {
    vi.mocked(storage.claimNextDayNote).mockResolvedValueOnce(
      claim("2026-12-23"),
    );
    vi.mocked(aiChat).mockImplementation(async () => {
      vi.mocked(storage.getAiSharingStatus).mockResolvedValue({
        allowed: false,
        answered: true,
        version: null,
      });
      return note("You liked the lemon soup.");
    });
    await run();
    expect(storage.finishDayNote).toHaveBeenCalledWith(
      "u1",
      "2026-12-23",
      null,
    );
  });

  it("settles a day with nothing to read without asking the AI", async () => {
    vi.mocked(storage.claimNextDayNote).mockResolvedValueOnce(
      claim("2026-12-23", "How do I make myself throw up after eating?"),
    );
    await run();
    expect(aiChat).not.toHaveBeenCalled();
    expect(storage.finishDayNote).toHaveBeenCalledWith(
      "u1",
      "2026-12-23",
      null,
    );
  });

  it.each([
    ["nothing to say", note(null)],
    ["a note that fails the checks", note("You want 1500 calories.")],
    ["broken JSON", createMockChatCompletion("You liked")],
    ["another shape", createMockChatCompletion('{"text":"You liked soup."}')],
    ["no answer", createMockChatCompletion(null)],
  ])("settles the day without a note: %s", async (_, reply) => {
    vi.mocked(storage.claimNextDayNote).mockResolvedValueOnce(
      claim("2026-12-23"),
    );
    vi.mocked(aiChat).mockResolvedValue(reply);
    await run();
    expect(storage.finishDayNote).toHaveBeenCalledWith(
      "u1",
      "2026-12-23",
      null,
    );
  });

  // The logger adds the user's id to every line: "allergy" or "harm" beside it
  // would be a health record of its own.
  it.each([
    ["You are allergic to peanuts.", "content"],
    ["You purged after dinner.", "content"],
    ["You asked for diabetic-friendly lunches.", "content"],
    ["You planned 3 dinners.", "number"],
    ["a".repeat(400), "length"],
  ])(
    "logs no health reason for a thrown-away note: %s",
    async (text, reason) => {
      vi.mocked(storage.claimNextDayNote).mockResolvedValueOnce(
        claim("2026-12-23"),
      );
      vi.mocked(aiChat).mockResolvedValue(note(text));
      await run();
      expect(vi.mocked(logger.info).mock.calls).toEqual([
        [{ reason }, expect.any(String)],
      ]);
    },
  );

  it("stops at a failed call, leaves the claim, and doesn't throw", async () => {
    vi.mocked(storage.claimNextDayNote).mockResolvedValue(claim("2026-12-23"));
    vi.mocked(aiChat).mockRejectedValue(new Error("timeout"));
    await expect(run()).resolves.toBeUndefined();
    expect(aiChat).toHaveBeenCalledTimes(1);
    expect(storage.finishDayNote).not.toHaveBeenCalled();
  });
});
