// @vitest-environment node
import fs from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AI_RECIPIENTS } from "@shared/lib/ai-sharing";
import { AI_SEND_OCCASIONS, AI_SENT_KINDS } from "@shared/lib/ai-sends";
import { AI_FEATURES } from "../ai-models";
import {
  AI_SEND_SOURCES,
  installAiSendWriter,
  logAiSend,
  resetAiSendLogForTests,
} from "../ai-send-log";
import { reportError } from "../error-reporter";
import { runForUser, setAiTurn, setAiTurnMessage } from "../request-context";

vi.mock("../error-reporter", () => ({ reportError: vi.fn() }));

const writer = vi.fn();

beforeEach(() => {
  vi.mocked(reportError).mockReset();
  writer.mockReset().mockResolvedValue(undefined);
  installAiSendWriter(writer);
});
afterEach(resetAiSendLogForTests);

describe("logAiSend", () => {
  it("saves who, what kinds and which companies, once per call", () => {
    runForUser("user-1", () =>
      logAiSend("receipt-scan", ["openrouter", "google-vertex"]),
    );
    expect(writer).toHaveBeenCalledTimes(1);
    expect(writer).toHaveBeenCalledWith({
      userId: "user-1",
      requestId: expect.any(String),
      occasion: "photo_scan",
      sent: ["photo"],
      lookedUp: [],
      companies: ["OpenRouter", "Google"],
      messageId: null,
    });
  });

  it("gives the requests of one run the same id, and another run its own", () => {
    runForUser("user-1", () => {
      logAiSend("coach-weekly-report", ["openrouter"]);
      logAiSend("coach-weekly-report", ["google-vertex"]);
    });
    runForUser("user-1", () =>
      logAiSend("coach-weekly-report", ["openrouter"]),
    );
    const ids = writer.mock.calls.map(([send]) => send.requestId);
    expect(ids[0]).toBe(ids[1]);
    expect(ids[2]).not.toBe(ids[0]);
  });

  it("reports a failed save and never throws", async () => {
    const error = new Error("db down");
    writer.mockRejectedValue(error);
    runForUser("user-1", () => logAiSend("food-nlp-parse", ["openrouter"]));
    await vi.waitFor(() =>
      expect(reportError).toHaveBeenCalledWith(error, "ai-send-log"),
    );
  });

  it("reports a save that fails at once and never throws", () => {
    const error = new Error("not async");
    writer.mockImplementation(() => {
      throw error;
    });
    expect(() =>
      runForUser("user-1", () => logAiSend("food-nlp-parse", ["openrouter"])),
    ).not.toThrow();
    expect(reportError).toHaveBeenCalledWith(error, "ai-send-log");
  });

  it("saves nothing for shared recipe work with no user, without a fault", () => {
    logAiSend("canonical-editorial", ["openrouter"]);
    logAiSend("picture", ["runware"]);
    logAiSend("script-seed-macros", ["openrouter"]);
    expect(writer).not.toHaveBeenCalled();
    expect(reportError).not.toHaveBeenCalled();
  });

  it("reports a feature that sends a user's data but has no user", () => {
    logAiSend("coach-pro-chat", ["openrouter"]);
    expect(writer).not.toHaveBeenCalled();
    expect(reportError).toHaveBeenCalledWith(
      expect.objectContaining({
        message: expect.stringContaining("coach-pro-chat"),
      }),
      "ai-send-log",
    );
  });
});

describe("logAiSend in a chat turn", () => {
  const logged = () => writer.mock.calls.map(([send]) => send);

  it("files every request of a turn under the chat it came from", () => {
    runForUser("user-1", () => {
      setAiTurn("coach");
      logAiSend("recipe-chat", ["openrouter"]);
      logAiSend("ingredient-substitution", ["openrouter"]);
    });
    runForUser("user-1", () => {
      setAiTurn("recipe_chat");
      logAiSend("finder-extract-query", ["openrouter"]);
    });
    expect(logged().map((s) => s.occasion)).toEqual([
      "coach",
      "coach",
      "recipe_chat",
    ]);
  });

  it("still names what each request itself held", () => {
    runForUser("user-1", () => {
      setAiTurn("recipe_chat");
      logAiSend("finder-extract-query", ["openrouter"]);
    });
    expect(logged()[0].sent).toEqual(["message", "earlier_messages", "diet"]);
  });

  it("links the message once it is saved", () => {
    runForUser("user-1", () => {
      setAiTurn("recipe_chat");
      logAiSend("finder-classify-turn", ["openrouter"]);
      setAiTurnMessage(42);
      logAiSend("recipe-chat", ["openrouter"]);
    });
    expect(logged().map((s) => s.messageId)).toEqual([null, 42]);
  });

  it.each(["picture", "picture-cutout", "image-art-direction"] as const)(
    "keeps %s an entry of its own, with no message",
    (source) => {
      runForUser("user-1", () => {
        setAiTurn("recipe_chat");
        setAiTurnMessage(42);
        logAiSend(source, ["runware"]);
      });
      expect(logged()[0]).toMatchObject({
        occasion: "picture",
        messageId: null,
      });
    },
  );

  it("takes the exact kinds when the caller knows them", () => {
    runForUser("user-1", () =>
      logAiSend("coach-pro-chat", ["openrouter"], {
        sent: ["message", "food_today"],
        lookedUp: ["pantry"],
      }),
    );
    expect(logged()[0]).toMatchObject({
      sent: ["message", "food_today"],
      lookedUp: ["pantry"],
    });
  });
});

describe("AI_SEND_SOURCES", () => {
  it("covers every AI feature", () => {
    for (const feature of Object.keys(AI_FEATURES)) {
      expect(AI_SEND_SOURCES).toHaveProperty([feature]);
    }
  });

  it("names at least one known kind and a known occasion for each", () => {
    for (const { occasion, sent } of Object.values(AI_SEND_SOURCES)) {
      expect(AI_SEND_OCCASIONS).toContain(occasion);
      expect(sent.length).toBeGreaterThan(0);
      for (const kind of sent) expect(AI_SENT_KINDS).toContain(kind);
    }
  });

  it("names goals for every feature whose file reads the user's goal", () => {
    const files = fs
      .readdirSync("server/services", { recursive: true, encoding: "utf8" })
      .filter((f) => f.endsWith(".ts") && !f.includes("__tests__"));
    const features = files.flatMap((file) => {
      const text = fs.readFileSync(`server/services/${file}`, "utf8");
      if (!/\bprimaryGoal\b|\bdailyCalorieGoal\b/.test(text)) return [];
      return [...text.matchAll(/\baiChat\(\s*"([a-z-]+)"/g)].map((m) => m[1]);
    });
    expect(features.sort()).toEqual([
      "ingredient-substitution",
      "inspired-suggestions",
      "menu-scan",
      "pantry-meal-plan",
    ]);
    for (const feature of features) {
      expect(
        AI_SEND_SOURCES[feature as keyof typeof AI_SEND_SOURCES].sent,
        feature,
      ).toContain("goals");
    }
  });

  // Data that reaches a prompt from another file, so it is easy to miss.
  it.each([
    ["recipe-chat", "screen"], // sent with the message
    ["recipe-generate", "photo_result"], // a cooking session's ingredients
    ["ingredient-substitution", "photo_result"], // the same
    ["inspired-suggestions", "recipe_titles"], // found on other sites
    ["coach-weekly-report", "recent_food"], // meal patterns
  ] as const)("%s names %s", (source, kind) => {
    expect(AI_SEND_SOURCES[source].sent).toContain(kind);
  });

  // A new name here needs a reason: its requests are listed for nobody.
  it("lets only scripts and shared recipe content go out with no user", () => {
    const allowed = Object.entries(AI_SEND_SOURCES)
      .filter(([, s]) => "withoutUser" in s && s.withoutUser)
      .map(([name]) => name)
      .sort();
    expect(allowed).toEqual([
      "canonical-editorial",
      "image-art-direction",
      "picture",
      "picture-cutout",
      "script-backfill-macros",
      "script-backfill-spice",
      "script-seed-macros",
    ]);
  });
});

describe("every exit records", () => {
  const read = (file: string) => fs.readFileSync(file, "utf8");

  it("aiChat calls the AI library only from its one recording function", () => {
    const calls = read("server/lib/ai-client.ts").match(
      /\.chat\.completions\.create\(/g,
    );
    // `send`, and the busy retry of a request `send` already recorded (2).
    expect(calls).toHaveLength(3);
  });

  it("the server installs the writer at start", () => {
    expect(read("server/index.ts")).toContain(
      "installAiSendWriter(storage.recordAiSend)",
    );
  });

  it("uses names the permission screen shows", () => {
    expect(AI_RECIPIENTS.map((r) => r.name)).toEqual(
      expect.arrayContaining(["OpenRouter", "Google", "Runware", "OpenAI"]),
    );
  });
});
