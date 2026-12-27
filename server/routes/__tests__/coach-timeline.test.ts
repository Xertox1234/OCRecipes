import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import request from "supertest";
import { storage } from "../../storage";
import { withUsedButtons } from "../../services/composed-card/used";
import { register } from "../coach-timeline";
import {
  createMockChatConversation,
  createMockChatMessage,
} from "../../__tests__/factories";
import { ConversationLimitError } from "../../storage/chat-errors";
import { writeDayNotes } from "../../services/day-notes/write-day-notes";

vi.mock("../../storage", () => ({
  storage: {
    getOrCreateMainCoachConversation: vi.fn(),
    deleteCoachChat: vi.fn(),
    getCoachTimeline: vi.fn(),
    getUser: vi.fn(),
  },
}));
vi.mock("../../services/composed-card/used", () => ({
  withUsedButtons: vi.fn(async (messages: unknown) => messages),
}));
vi.mock("../../services/write-cards/enrich", () => ({
  enrichWriteCardBlocks: vi.fn(async (messages: unknown) => messages),
}));
vi.mock("../../services/day-notes/write-day-notes", () => ({
  writeDayNotes: vi.fn(async () => undefined),
}));
vi.mock("../../middleware/auth");
vi.mock("express-rate-limit");

function createApp() {
  const app = express();
  app.use(express.json());
  register(app);
  return app;
}

describe("DELETE /api/chat/coach", () => {
  beforeEach(() => vi.clearAllMocks());

  it("deletes the signed-in user's Coach chat", async () => {
    vi.mocked(storage.deleteCoachChat).mockResolvedValue(undefined);
    const res = await request(createApp())
      .delete("/api/chat/coach")
      .set("Authorization", "Bearer token");
    expect(res.status).toBe(204);
    expect(storage.deleteCoachChat).toHaveBeenCalledExactlyOnceWith("1");
  });

  it("is a 500 when it fails", async () => {
    vi.mocked(storage.deleteCoachChat).mockRejectedValue(new Error("db"));
    const res = await request(createApp())
      .delete("/api/chat/coach")
      .set("Authorization", "Bearer token");
    expect(res.status).toBe(500);
  });
});

describe("POST /api/chat/main", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns the signed-in user's main coach conversation", async () => {
    const main = createMockChatConversation({
      id: 7,
      metadata: { main: true },
    });
    vi.mocked(storage.getOrCreateMainCoachConversation).mockResolvedValue(main);
    const res = await request(createApp())
      .post("/api/chat/main")
      .set("Authorization", "Bearer token");
    expect(res.status).toBe(200);
    expect(res.body.id).toBe(7);
    expect(storage.getOrCreateMainCoachConversation).toHaveBeenCalledWith("1");
  });

  it("is a 409 when the user has the most chats allowed", async () => {
    vi.mocked(storage.getOrCreateMainCoachConversation).mockRejectedValue(
      new ConversationLimitError(),
    );
    const res = await request(createApp())
      .post("/api/chat/main")
      .set("Authorization", "Bearer token")
      .set("X-Timezone", "America/Phoenix");
    expect(res.status).toBe(409);
    expect(writeDayNotes).not.toHaveBeenCalled();
  });

  describe("the notes about past days", () => {
    beforeEach(() => {
      vi.mocked(storage.getOrCreateMainCoachConversation).mockResolvedValue(
        createMockChatConversation({ id: 7 }),
      );
    });

    it("starts writing them by the phone's days, and doesn't wait", async () => {
      vi.mocked(writeDayNotes).mockReturnValueOnce(new Promise(() => {}));
      const res = await request(createApp())
        .post("/api/chat/main")
        .set("X-Timezone", "America/Phoenix");
      expect(res.status).toBe(200);
      expect(writeDayNotes).toHaveBeenCalledTimes(1);
      expect(writeDayNotes).toHaveBeenCalledWith("1", {
        tz: "America/Phoenix",
      });
    });

    // A day settled by the wrong midnight stays that way. Apps from before the
    // notes send no zone, and must not start a paid request.
    it.each([
      ["no time zone", undefined],
      ["a time zone nobody knows", "Mars/Olympus"],
    ])("writes none with %s", async (_, zone) => {
      const call = request(createApp()).post("/api/chat/main");
      const res = await (zone ? call.set("X-Timezone", zone) : call);
      expect(res.status).toBe(200);
      expect(writeDayNotes).not.toHaveBeenCalled();
    });
  });
});

describe("GET /api/chat/timeline", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(storage.getCoachTimeline).mockResolvedValue({
      messages: [createMockChatMessage({ id: 3, content: "hi" })],
      hasMore: true,
      hasNewer: false,
    });
  });

  it("marks the used buttons on cards the Coach put together", async () => {
    vi.mocked(withUsedButtons).mockImplementationOnce(async (messages) =>
      messages.map((m) => ({ ...m, content: "marked" })),
    );
    const res = await request(createApp())
      .get("/api/chat/timeline")
      .set("X-Timezone", "America/Phoenix");
    expect(res.body.messages[0].content).toBe("marked");
    expect(withUsedButtons).toHaveBeenCalledWith(
      expect.any(Array),
      "1",
      "America/Phoenix",
    );
  });

  it("returns a page of the user's coach messages, 50 by default", async () => {
    const res = await request(createApp())
      .get("/api/chat/timeline")
      .set("Authorization", "Bearer token");
    expect(res.status).toBe(200);
    expect(res.body.hasMore).toBe(true);
    expect(res.body.hasNewer).toBe(false);
    expect(res.body.messages[0].id).toBe(3);
    expect(storage.getCoachTimeline).toHaveBeenCalledWith("1", {
      before: undefined,
      limit: 50,
    });
  });

  it("passes the cursor and a smaller limit through", async () => {
    await request(createApp())
      .get("/api/chat/timeline?before=42&limit=20")
      .set("Authorization", "Bearer token");
    expect(storage.getCoachTimeline).toHaveBeenCalledWith("1", {
      before: 42,
      limit: 20,
    });
  });

  it.each(["after", "around"])("passes %s through", async (param) => {
    await request(createApp())
      .get(`/api/chat/timeline?${param}=42`)
      .set("Authorization", "Bearer token");
    expect(storage.getCoachTimeline).toHaveBeenCalledWith("1", {
      [param]: 42,
      limit: 50,
    });
  });

  it("opens a day at its midnight where the phone is", async () => {
    await request(createApp())
      .get("/api/chat/timeline?from=2026-12-16")
      // UTC-7 all year: no clock change for time zone data to differ on.
      .set("X-Timezone", "America/Phoenix")
      .set("Authorization", "Bearer token");
    expect(storage.getCoachTimeline).toHaveBeenCalledWith("1", {
      from: new Date("2026-12-16T07:00:00Z"),
      limit: 50,
    });
  });

  it.each([
    "before=abc",
    "before=0",
    "after=0",
    "around=x",
    "from=2026-02-30",
    "from=today",
    "before=9&after=3",
    "around=9&from=2026-12-16",
    "limit=0",
    "limit=101",
    "limit=x",
  ])("rejects %s (400)", async (query) => {
    const res = await request(createApp())
      .get(`/api/chat/timeline?${query}`)
      .set("Authorization", "Bearer token");
    expect(res.status).toBe(400);
    expect(storage.getCoachTimeline).not.toHaveBeenCalled();
  });

  it("never sends metadata.ai to the app (Coach v2 step 1)", async () => {
    vi.mocked(storage.getCoachTimeline).mockResolvedValue({
      messages: [
        createMockChatMessage({
          id: 4,
          role: "assistant",
          metadata: { blocks: [], ai: { requestId: "r", calls: [] } },
        }),
        createMockChatMessage({
          id: 5,
          role: "assistant",
          metadata: { ai: { requestId: "r", calls: [] } },
        }),
      ],
      hasMore: false,
      hasNewer: false,
    });
    const res = await request(createApp())
      .get("/api/chat/timeline")
      .set("Authorization", "Bearer token");
    expect(res.status).toBe(200);
    expect(res.body.messages[0].metadata).toEqual({ blocks: [] });
    expect(res.body.messages[1].metadata).toBeNull();
  });
});
