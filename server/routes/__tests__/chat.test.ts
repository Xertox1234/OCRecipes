import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { EventEmitter } from "node:events";
import express, { type Request, type Response } from "express";
import type { ChatMessage } from "@shared/schema";
import request from "supertest";
import { buildCoachBrief } from "../../services/coach-brief";

import { readLookingBackAllowed } from "../../services/coach-pro-chat/card-request";
import { storage } from "../../storage";
import { logger } from "../../lib/logger";
import { sendError } from "../../lib/api-errors";
import { rejectOverlappingChatTurn } from "../../lib/in-flight";
import { requireAuth } from "../../middleware/auth";
import {
  generateCoachResponse,
  generateCoachProResponse,
} from "../../services/nutrition-coach";
import { generateRecipeChatResponse } from "../../services/recipe-chat";
import { STANDARD_SAFETY_MESSAGE } from "../../services/coach-pro-chat";
import { register } from "../chat";
import { getBlocksSystemPrompt } from "../../services/coach-blocks";
import { findCommunity } from "../../services/recipe-finder/find-community";
import { findInspired } from "../../services/recipe-finder/find-inspired";
import { classifyTurn } from "../../services/recipe-finder/classify-turn";
import { extractOfferDetails } from "../../services/recipe-finder/extract-query";
import type {
  FinderBlock,
  RecipeResultsBlock,
} from "@shared/schemas/recipe-finder";
import {
  createMockChatConversation,
  createMockChatMessage,
  createMockCoachWriteCard,
  createMockCommunityRecipe,
  createMockUser,
  createMockUserProfile,
} from "../../__tests__/factories";
import { ConversationLimitError } from "../../storage/chat-errors";
import { expectResponseToMatch } from "../../../test/utils/expect-response-schema";
import { remixConversationMetadataSchema } from "@shared/schemas/recipe-chat";

// metadata.ai (Coach v2 step 1) is off by default so the saved metadata stays
// as each test reads it; the "metadata.ai" tests switch the real one on.
const aiMeta = vi.hoisted(() => ({ real: false }));
vi.mock("../../lib/ai-call-metadata", async (importOriginal) => {
  const real =
    await importOriginal<typeof import("../../lib/ai-call-metadata")>();
  return {
    ...real,
    withAiMetadata: (...a: Parameters<typeof real.withAiMetadata>) =>
      aiMeta.real ? real.withAiMetadata(...a) : a[0],
  };
});

vi.mock("../../services/coach-brief", () => ({
  buildCoachBrief: vi.fn(async () => ({
    greeting: "Good afternoon.",
    recap: "Nothing logged yet today.",
    stats: [],
    pointer: null,
    reminder: null,
    suggestions: [],
    text: "Good afternoon.\n\nNothing logged yet today.",
  })),
}));

vi.mock("../../storage", () => ({
  storage: {
    getAiSharingStatus: vi.fn(),
    getSubscriptionStatus: vi.fn(),
    getEffectiveTierForUser: vi.fn(),
    getChatConversations: vi.fn(),
    createChatConversation: vi.fn(),
    getChatConversation: vi.fn(),
    getChatMessages: vi.fn(),
    createChatMessage: vi.fn(),
    createChatMessageWithLimitCheck: vi.fn(),
    getChatMessageByTurnKey: vi.fn(),
    getChatMessageCount: vi.fn(),
    getUser: vi.fn(),
    getUserProfile: vi.fn(),
    getDailySummary: vi.fn(),
    updateChatConversationTitle: vi.fn(),
    deleteChatConversation: vi.fn(),
    deleteChatMessage: vi.fn(),
    refundUndeliveredMessage: vi.fn(),
    settleRegenerate: vi.fn(),
    reportChatMessage: vi.fn(),
    setChatMessageFeedback: vi.fn(),
    clearChatMessageFeedback: vi.fn(),
    getCoachCachedResponse: vi.fn().mockResolvedValue(null),
    setCoachCachedResponse: vi.fn().mockResolvedValue(undefined),
    getCommunityRecipe: vi.fn(),
    getActiveNotebookEntries: vi.fn().mockResolvedValue([]),
    getDailyLogsInRange: vi.fn().mockResolvedValue([]),
    getCommitmentsWithDueFollowUp: vi.fn().mockResolvedValue([]),
    getMostEatenFoods: vi.fn().mockResolvedValue([]),
    getDailyLogItems: vi.fn().mockResolvedValue([]),
    createNotebookEntries: vi.fn().mockResolvedValue([]),
    archiveOldEntries: vi.fn().mockResolvedValue(0),
    pinChatConversation: vi.fn(),
    createFinderUserMessage: vi.fn(),
    claimRecipeGeneration: vi.fn(),
    claimSpoonacularSearch: vi.fn(),
    countInspiredSuggestionsSince: vi.fn().mockResolvedValue(0),
    getWriteCard: vi.fn().mockResolvedValue(undefined),
    getLiveWriteCard: vi.fn().mockResolvedValue(undefined),
    setWriteCardEdits: vi.fn().mockResolvedValue(false),
    createWriteCard: vi.fn(),
    getWriteCardsByIds: vi.fn().mockResolvedValue([]),
  },
}));

vi.mock("../../services/nutrition-coach", () => ({
  generateCoachResponse: vi.fn(),
  generateCoachProResponse: vi.fn(),
  SAFETY_OVERRIDE_SENTINEL: "\x00SAFETY_OVERRIDE\x00",
  PROVIDER_FAILURE_SENTINEL: "\x00PROVIDER_FAILURE\x00",
}));

vi.mock("../../services/coach-prompt", () => ({
  // The free-tier path hashes a response-cache key that includes this.
  getSystemPromptTemplateVersion: vi.fn().mockReturnValue("test"),
}));

vi.mock("../../services/coach-blocks", async () => ({
  // The real parser: the aborted-turn path relies on it to drop a
  // half-written block fence.
  parseBlocksFromContent: vi.fn(
    (
      await vi.importActual<typeof import("../../services/coach-blocks")>(
        "../../services/coach-blocks",
      )
    ).parseBlocksFromContent,
  ),
  BLOCKS_SYSTEM_PROMPT: "test prompt",
  getBlocksSystemPrompt: vi.fn().mockReturnValue("test prompt"),
  // The real rule: a user without the health consent gets no commitment card.
  dropCommitmentCards: (blocks: { type: string }[]) =>
    blocks.filter((b) => b.type !== "commitment_card"),
}));

vi.mock("../../services/notebook-extraction", () => ({
  extractNotebookEntries: vi.fn().mockResolvedValue([]),
}));

// Keep the real `handleCoachChat` (the streaming tests `for await` over its
// async generator) but stub `tryArchiveNotebook` — GET /messages fires it via
// `fireAndForget`, so the real service would run its storage import graph on the
// microtask queue after each test resolves and mutate shared mocks for the next
// test (cross-file flakiness). See docs/rules/testing.md (fire-and-forget rule)
// + the vi-mock-mix solution. Async factory because vi.mock is hoisted.
vi.mock("../../services/coach-pro-chat", async () => {
  const actual = await vi.importActual<
    typeof import("../../services/coach-pro-chat")
  >("../../services/coach-pro-chat");
  return {
    ...actual,
    tryArchiveNotebook: vi.fn().mockResolvedValue(undefined),
  };
});

// Stub ONLY the streaming generator — buildRecipeContext/buildRemixSystemPrompt
// from the same module must stay real (the recipe branch calls them before
// streaming). Async factory because vi.mock is hoisted.
vi.mock("../../services/recipe-chat", async () => {
  const actual = await vi.importActual<
    typeof import("../../services/recipe-chat")
  >("../../services/recipe-chat");
  return {
    ...actual,
    generateRecipeChatResponse: vi.fn(),
  };
});

// Recipe finder: stub only the AI/Spoonacular/search boundaries — the entry
// rules, transition, fallback text and orchestration stay real.
vi.mock("../../services/recipe-finder/extract-query", () => ({
  extractQuery: vi.fn(async (text: string) => ({ q: text.slice(0, 200) })),
  rawQuery: vi.fn((text: string) => ({ q: text.slice(0, 200) })),
  extractOfferDetails: vi.fn(),
}));
vi.mock("../../services/recipe-finder/ask-follow-ups", () => ({
  askDishFollowUps: vi.fn(async () => []),
}));
vi.mock("../../services/recipe-finder/find-community", () => ({
  findCommunity: vi.fn(),
}));
vi.mock("../../services/recipe-finder/find-inspired", () => ({
  findInspired: vi.fn(),
}));
vi.mock("../../services/recipe-finder/ask-clarifying", () => ({
  askClarifying: vi.fn(),
  FALLBACK_QUESTIONS: [],
}));
vi.mock("../../services/recipe-finder/classify-turn", () => ({
  classifyTurn: vi.fn(),
  CLASSIFY_TURN_TIMEOUT_MS: 6000,
}));

vi.mock("../../lib/openai", () => ({
  isAiConfigured: true,
  openai: {},
  OPENAI_TIMEOUT_MS: 30000,
  OPENAI_VISION_TIMEOUT_MS: 60000,
}));

vi.mock("../../middleware/auth");

vi.mock("express-rate-limit");

function createApp() {
  const app = express();
  app.use(express.json());
  register(app);
  return app;
}

describe("Chat Routes", () => {
  let app: express.Express;

  beforeEach(() => {
    vi.clearAllMocks();
    // clearAllMocks clears calls but NOT implementations — reset the recipe
    // stream stub fully so a later recipe-path test can never silently
    // inherit another test's mockImplementation (per the clearallmocks
    // once-queue solution doc).
    vi.mocked(generateRecipeChatResponse).mockReset();
    vi.mocked(storage.getEffectiveTierForUser).mockResolvedValue("free");
    app = createApp();
  });

  describe("GET /api/chat/conversations", () => {
    it("returns conversations list", async () => {
      const mockConvos = [createMockChatConversation({ title: "Chat 1" })];
      vi.mocked(storage.getChatConversations).mockResolvedValue(mockConvos);
      const convos = JSON.parse(JSON.stringify(mockConvos));

      const res = await request(app)
        .get("/api/chat/conversations")
        .set("Authorization", "Bearer token");

      expect(res.status).toBe(200);
      expect(res.body).toEqual(convos);
    });
  });

  describe("GET /api/chat/conversations/:id", () => {
    it("returns conversation with messageCount and nearLimit: false when under 500", async () => {
      const convo = createMockChatConversation({ id: 1 });
      vi.mocked(storage.getChatConversation).mockResolvedValue(convo);
      vi.mocked(storage.getChatMessageCount).mockResolvedValue(42);

      const res = await request(app)
        .get("/api/chat/conversations/1")
        .set("Authorization", "Bearer token");

      expect(res.status).toBe(200);
      expect(res.body.messageCount).toBe(42);
      expect(res.body.nearLimit).toBe(false);
    });

    it("returns nearLimit: true when messageCount > 500", async () => {
      const convo = createMockChatConversation({ id: 1 });
      vi.mocked(storage.getChatConversation).mockResolvedValue(convo);
      vi.mocked(storage.getChatMessageCount).mockResolvedValue(501);

      const res = await request(app)
        .get("/api/chat/conversations/1")
        .set("Authorization", "Bearer token");

      expect(res.status).toBe(200);
      expect(res.body.messageCount).toBe(501);
      expect(res.body.nearLimit).toBe(true);
    });

    it("returns 404 when conversation is not found", async () => {
      vi.mocked(storage.getChatConversation).mockResolvedValue(undefined);

      const res = await request(app)
        .get("/api/chat/conversations/999")
        .set("Authorization", "Bearer token");

      expect(res.status).toBe(404);
    });
  });

  describe("POST /api/chat/conversations", () => {
    it("creates a new conversation", async () => {
      const convo = createMockChatConversation({ title: "New Chat" });
      vi.mocked(storage.createChatConversation).mockResolvedValue(convo);

      const res = await request(app)
        .post("/api/chat/conversations")
        .set("Authorization", "Bearer token")
        .send({ title: "My Chat" });

      expect(res.status).toBe(201);
      expect(res.body.id).toBe(1);
    });

    // Audit 2026-11-24, L85.
    it("answers 409 once the user has the most conversations allowed", async () => {
      vi.mocked(storage.createChatConversation).mockRejectedValue(
        new ConversationLimitError(),
      );

      const res = await request(app)
        .post("/api/chat/conversations")
        .set("Authorization", "Bearer token")
        .send({ title: "One too many" });

      expect(res.status).toBe(409);
      expect(res.body.code).toBe("LIMIT_REACHED");
      expect(res.body.error).toMatch(/1,000 chats/);
    });

    it("uses default title", async () => {
      const convo = createMockChatConversation({ title: "New Chat" });
      vi.mocked(storage.createChatConversation).mockResolvedValue(convo);

      const res = await request(app)
        .post("/api/chat/conversations")
        .set("Authorization", "Bearer token")
        .send({});

      expect(res.status).toBe(201);
      expect(storage.createChatConversation).toHaveBeenCalledWith(
        "1",
        "New Chat",
        "coach",
        null,
      );
    });

    it("creates remix conversation with sourceRecipeId and metadata", async () => {
      const sourceRecipe = createMockCommunityRecipe({
        id: 42,
        title: "Original Pasta",
        authorId: "1",
        isPublic: true,
      });
      vi.mocked(storage.getCommunityRecipe).mockResolvedValue(sourceRecipe);
      const convo = createMockChatConversation({
        type: "remix",
        title: "Remix: Original Pasta",
        metadata: {
          sourceRecipeId: 42,
          sourceRecipeTitle: "Original Pasta",
        },
      });
      vi.mocked(storage.createChatConversation).mockResolvedValue(convo);
      vi.mocked(storage.createChatMessage).mockResolvedValue(
        createMockChatMessage(),
      );

      const res = await request(app)
        .post("/api/chat/conversations")
        .set("Authorization", "Bearer token")
        .send({ type: "remix", sourceRecipeId: 42 });

      expect(res.status).toBe(201);
      expect(storage.createChatConversation).toHaveBeenCalledWith(
        "1",
        "Remix: Original Pasta",
        "remix",
        { sourceRecipeId: 42, sourceRecipeTitle: "Original Pasta" },
      );
      // The app reads what was saved, to open the chat as a remix again.
      expectResponseToMatch(
        vi.mocked(storage.createChatConversation).mock.lastCall?.[3],
        remixConversationMetadataSchema,
      );
    });

    it("returns 400 for remix without sourceRecipeId", async () => {
      const res = await request(app)
        .post("/api/chat/conversations")
        .set("Authorization", "Bearer token")
        .send({ type: "remix" });

      expect(res.status).toBe(400);
      expect(res.body.error).toContain("sourceRecipeId");
    });

    it("returns 404 for remix with non-existent recipe", async () => {
      vi.mocked(storage.getCommunityRecipe).mockResolvedValue(undefined);

      const res = await request(app)
        .post("/api/chat/conversations")
        .set("Authorization", "Bearer token")
        .send({ type: "remix", sourceRecipeId: 999 });

      expect(res.status).toBe(404);
    });

    it("returns 404 for remix with private recipe owned by another user", async () => {
      const privateRecipe = createMockCommunityRecipe({
        id: 10,
        authorId: "other-user",
        isPublic: false,
      });
      vi.mocked(storage.getCommunityRecipe).mockResolvedValue(privateRecipe);

      const res = await request(app)
        .post("/api/chat/conversations")
        .set("Authorization", "Bearer token")
        .send({ type: "remix", sourceRecipeId: 10 });

      expect(res.status).toBe(404);
    });
  });

  describe("GET /api/chat/conversations/:id/messages", () => {
    it("returns messages for a conversation", async () => {
      vi.mocked(storage.getChatConversation).mockResolvedValue(
        createMockChatConversation(),
      );
      const mockMessages = [
        createMockChatMessage({ role: "user", content: "Hello" }),
      ];
      vi.mocked(storage.getChatMessages).mockResolvedValue(mockMessages);
      const messages = JSON.parse(JSON.stringify(mockMessages));

      const res = await request(app)
        .get("/api/chat/conversations/1/messages")
        .set("Authorization", "Bearer token");

      expect(res.status).toBe(200);
      expect(res.body).toEqual(messages);
    });

    it("never sends metadata.ai to the app; other keys stay (Coach v2 step 1)", async () => {
      vi.mocked(storage.getChatConversation).mockResolvedValue(
        createMockChatConversation(),
      );
      vi.mocked(storage.getChatMessages).mockResolvedValue([
        createMockChatMessage({
          id: 9,
          role: "assistant",
          metadata: {
            feedback: { rating: "up" },
            ai: { requestId: "r", calls: [], totalCostUsd: 0 },
          },
        }),
        createMockChatMessage({
          id: 10,
          role: "assistant",
          metadata: { ai: { requestId: "r", calls: [], totalCostUsd: 0 } },
        }),
      ]);
      const res = await request(app)
        .get("/api/chat/conversations/1/messages")
        .set("Authorization", "Bearer token");
      expect(res.status).toBe(200);
      expect(res.body[0].metadata).toEqual({ feedback: { rating: "up" } });
      expect(res.body[1].metadata).toBeNull();
      expect(JSON.stringify(res.body)).not.toContain("requestId");
    });

    it("GET messages reports the saved status and receipt", async () => {
      vi.mocked(storage.getChatConversation).mockResolvedValue(
        createMockChatConversation(),
      );
      const cardId = "6f1c2b9e-1a2b-4c3d-8e9f-0a1b2c3d4e5f";
      const payload = {
        items: [
          {
            name: "Large eggs",
            unitLabel: "egg",
            perUnit: { calories: 72, protein: 6, carbs: 0, fat: 5 },
            count: 2,
            source: "lookup",
          },
        ],
        mealType: "breakfast",
        day: "today",
      };
      vi.mocked(storage.getChatMessages).mockResolvedValue([
        createMockChatMessage({ role: "user", content: "two eggs" }),
        createMockChatMessage({
          id: 2,
          role: "assistant",
          content: "Here's what I've got.",
          metadata: {
            blocks: [
              {
                type: "write_card",
                cardId,
                kind: "food",
                payload,
                status: "live",
              },
            ],
          },
        }),
      ]);
      vi.mocked(storage.getWriteCardsByIds).mockResolvedValue([
        createMockCoachWriteCard({
          id: cardId,
          kind: "food",
          payload,
          edits: { counts: [3] },
          status: "saved",
          savedRefs: { scannedItemIds: [1] },
        }),
      ]);

      const res = await request(app)
        .get("/api/chat/conversations/1/messages")
        .set("Authorization", "Bearer token");

      expect(res.status).toBe(200);
      expect(storage.getWriteCardsByIds).toHaveBeenCalledWith("1", [cardId]);
      expect(res.body[1].metadata.blocks[0]).toEqual({
        type: "write_card",
        cardId,
        kind: "food",
        payload,
        edits: { counts: [3] },
        status: "saved",
        receipt: "✓ Logged to Breakfast · 216 cal",
      });
    });

    // Audit 2026-11-24, L107: the user's saved timezone decides whether a
    // live food card's day is over; with none saved the card stays live.
    it.each([
      ["America/New_York", "expired"],
      [null, "live"],
    ])(
      "GET messages with saved timezone %s serves a two-day-old food card as %s",
      async (timezone, status) => {
        vi.mocked(storage.getChatConversation).mockResolvedValue(
          createMockChatConversation(),
        );
        const cardId = "6f1c2b9e-1a2b-4c3d-8e9f-0a1b2c3d4e5f";
        vi.mocked(storage.getChatMessages).mockResolvedValue([
          createMockChatMessage({
            role: "assistant",
            metadata: {
              blocks: [
                { type: "write_card", cardId, kind: "food", status: "live" },
              ],
            },
          }),
        ]);
        vi.mocked(storage.getWriteCardsByIds).mockResolvedValue([
          createMockCoachWriteCard({
            id: cardId,
            kind: "food",
            status: "live",
            createdAt: new Date(Date.now() - 48 * 3600_000),
          }),
        ]);
        vi.mocked(storage.getUser).mockResolvedValue(
          createMockUser({ timezone }),
        );

        const res = await request(app)
          .get("/api/chat/conversations/1/messages")
          .set("Authorization", "Bearer token");

        expect(res.status).toBe(200);
        expect(res.body[0].metadata.blocks[0].status).toBe(status);
      },
    );

    it("GET messages without write cards does not read card rows", async () => {
      vi.mocked(storage.getChatConversation).mockResolvedValue(
        createMockChatConversation(),
      );
      vi.mocked(storage.getChatMessages).mockResolvedValue([
        createMockChatMessage({ role: "user", content: "Hello" }),
      ]);
      await request(app)
        .get("/api/chat/conversations/1/messages")
        .set("Authorization", "Bearer token");
      expect(storage.getWriteCardsByIds).not.toHaveBeenCalled();
    });

    it("returns 404 for unknown conversation", async () => {
      vi.mocked(storage.getChatConversation).mockResolvedValue(undefined);

      const res = await request(app)
        .get("/api/chat/conversations/999/messages")
        .set("Authorization", "Bearer token");

      expect(res.status).toBe(404);
    });

    it("returns 400 for invalid ID", async () => {
      const res = await request(app)
        .get("/api/chat/conversations/abc/messages")
        .set("Authorization", "Bearer token");

      expect(res.status).toBe(400);
    });
  });

  describe("POST /api/chat/conversations/:id/messages", () => {
    it("returns 404 for unknown conversation", async () => {
      vi.mocked(storage.getChatConversation).mockResolvedValue(undefined);

      const res = await request(app)
        .post("/api/chat/conversations/999/messages")
        .set("Authorization", "Bearer token")
        .send({ content: "Hello" });

      expect(res.status).toBe(404);
    });

    it("refuses a message while another turn in the conversation is still being answered", async () => {
      vi.mocked(storage.getChatConversation).mockResolvedValue(
        createMockChatConversation(),
      );
      // A photo turn holds the conversation through the same guard.
      const holder = new EventEmitter();
      const next = vi.fn();
      rejectOverlappingChatTurn(
        { userId: "1", params: { id: "1" } } as unknown as Request,
        holder as unknown as Response,
        next,
      );
      expect(next).toHaveBeenCalled();

      try {
        const res = await request(app)
          .post("/api/chat/conversations/1/messages")
          .set("Authorization", "Bearer token")
          .send({ content: "Hello" });

        expect(res.status).toBe(409);
        expect(res.body.code).toBe("REQUEST_IN_FLIGHT");
        expect(storage.getChatConversation).not.toHaveBeenCalled();
      } finally {
        holder.emit("close");
      }
    });

    // Audit 2026-11-24 L41: the recipe screen sends title + every ingredient
    // with no cap, so a long recipe's Ask Coach was refused outright.
    it("keeps a too-long screenContext instead of refusing the message", async () => {
      vi.mocked(storage.getChatConversation).mockResolvedValue(
        createMockChatConversation(),
      );

      const res = await request(app)
        .post("/api/chat/conversations/1/messages")
        .set("Authorization", "Bearer token")
        .send({
          content: "Is this healthy?",
          screenContext: "a, ".repeat(1000),
        });

      expect(res.body.code).not.toBe("VALIDATION_ERROR");
      expect(res.status).not.toBe(400);
    });

    it("returns 400 for empty content", async () => {
      vi.mocked(storage.getChatConversation).mockResolvedValue(
        createMockChatConversation(),
      );

      const res = await request(app)
        .post("/api/chat/conversations/1/messages")
        .set("Authorization", "Bearer token")
        .send({ content: "" });

      expect(res.status).toBe(400);
    });

    describe("premium gate — recipe/remix conversations", () => {
      // Free tier has aiCoach: true (throttled 3/day → the 429 tests below);
      // only recipe/remix message sends are premium-gated (recipeGeneration).
      it("returns 403 PREMIUM_REQUIRED for free tier on a recipe conversation and never starts work", async () => {
        vi.mocked(storage.getChatConversation).mockResolvedValue(
          createMockChatConversation({ type: "recipe" }),
        );
        vi.mocked(storage.getSubscriptionStatus).mockResolvedValue({
          tier: "free",
          expiresAt: null,
        });
        vi.mocked(storage.getEffectiveTierForUser).mockResolvedValue("free");

        const res = await request(app)
          .post("/api/chat/conversations/1/messages")
          .set("Authorization", "Bearer token")
          .send({ content: "Make me a pasta recipe" });

        expect(res.status).toBe(403);
        expect(res.body.code).toBe("PREMIUM_REQUIRED");
        expect(res.body.error).toContain("Recipe Generation");
        // The denial happened BEFORE any work: no message row, no AI call.
        expect(storage.createChatMessageWithLimitCheck).not.toHaveBeenCalled();
        expect(generateRecipeChatResponse).not.toHaveBeenCalled();
      });

      it("returns 403 PREMIUM_REQUIRED for free tier on a remix conversation", async () => {
        vi.mocked(storage.getChatConversation).mockResolvedValue(
          createMockChatConversation({ type: "remix" }),
        );
        vi.mocked(storage.getEffectiveTierForUser).mockResolvedValue("free");

        const res = await request(app)
          .post("/api/chat/conversations/1/messages")
          .set("Authorization", "Bearer token")
          .send({ content: "Remix this with tofu" });

        expect(res.status).toBe(403);
        expect(res.body.code).toBe("PREMIUM_REQUIRED");
        expect(res.body.error).toContain("Recipe Remix");
        expect(storage.createChatMessageWithLimitCheck).not.toHaveBeenCalled();
        expect(generateRecipeChatResponse).not.toHaveBeenCalled();
      });

      it("premium tier passes the gate on a recipe conversation and streams (non-vacuity control)", async () => {
        mockStreamingSetup();
        vi.mocked(storage.getChatConversation).mockResolvedValue(
          createMockChatConversation({ type: "recipe" }),
        );
        vi.mocked(generateRecipeChatResponse).mockImplementation(
          async function* () {
            yield { content: "Sure! Here's a pasta idea." };
          },
        );

        const res = await request(app)
          .post("/api/chat/conversations/1/messages")
          .set("Authorization", "Bearer token")
          .send({ content: "Make me a pasta recipe" });

        expect(res.status).toBe(200);
        expect(res.text).toContain('"done":true');
        // Load-bearing gate-passage proof: the limit check ran with the
        // PREMIUM recipe allocation (dailyRecipeGenerations: 20) on the
        // recipe path — i.e. checkPremiumFeature returned the features object.
        expect(storage.createChatMessageWithLimitCheck).toHaveBeenCalledWith(
          1,
          "1",
          expect.any(String),
          20,
          "recipe",
        );
      });

      it("free coach conversation passes the premium gate — throttled (429), never 403", async () => {
        // Two-sided control for the featureKey dispatch: a coach conversation
        // on the free tier reaches the daily-limit check (aiCoach is free,
        // dailyCoachMessages: 3), so a regression gating ALL chat as premium
        // turns this 429 into a 403.
        vi.mocked(storage.getChatConversation).mockResolvedValue(
          createMockChatConversation(),
        );
        vi.mocked(storage.getUser).mockResolvedValue(createMockUser());
        vi.mocked(storage.createChatMessageWithLimitCheck).mockResolvedValue(
          null,
        );

        const res = await request(app)
          .post("/api/chat/conversations/1/messages")
          .set("Authorization", "Bearer token")
          .send({ content: "Hello" });

        expect(res.status).toBe(429);
        expect(storage.createChatMessageWithLimitCheck).toHaveBeenCalledWith(
          1,
          "1",
          expect.any(String),
          3,
          "coach",
        );
      });
    });

    it("returns 429 when free tier daily coach limit reached", async () => {
      vi.mocked(storage.getChatConversation).mockResolvedValue(
        createMockChatConversation(),
      );
      vi.mocked(storage.getUser).mockResolvedValue(createMockUser());
      vi.mocked(storage.getSubscriptionStatus).mockResolvedValue({
        tier: "free",
        expiresAt: null,
      });
      vi.mocked(storage.getEffectiveTierForUser).mockResolvedValue("free");
      vi.mocked(storage.createChatMessageWithLimitCheck).mockResolvedValue(
        null,
      );

      const res = await request(app)
        .post("/api/chat/conversations/1/messages")
        .set("Authorization", "Bearer token")
        .send({ content: "Hello" });

      expect(res.status).toBe(429);
      expect(res.body.error).toBe("Daily chat message limit reached");
    });

    // Regenerate is free for a free user (owner decision 2026-11-30). The
    // real at-limit counting is proven against the database in
    // storage/__tests__/chat-quota.test.ts ("a free Regenerate").
    describe("Regenerate (regenerateOf)", () => {
      beforeEach(() => {
        vi.mocked(storage.getChatConversation).mockResolvedValue(
          createMockChatConversation(),
        );
        vi.mocked(storage.getUser).mockResolvedValue(createMockUser());
        vi.mocked(storage.getSubscriptionStatus).mockResolvedValue({
          tier: "free",
          expiresAt: null,
        });
        vi.mocked(storage.getEffectiveTierForUser).mockResolvedValue("free");
      });

      it("a free user's Regenerate at the limit reaches the limit check as a free redo", async () => {
        vi.mocked(storage.createChatMessageWithLimitCheck).mockResolvedValue(
          createMockChatMessage({ id: 9, role: "user", content: "Hello" }),
        );
        await request(app)
          .post("/api/chat/conversations/1/messages")
          .set("Authorization", "Bearer token")
          .send({ content: "Hello", regenerateOf: 41 });
        expect(storage.createChatMessageWithLimitCheck).toHaveBeenCalledWith(
          1,
          "1",
          "Hello",
          3,
          "coach",
          { regenerate: { messageId: 41, free: true } },
        );
        expect(storage.settleRegenerate).toHaveBeenCalledWith(
          "1",
          1,
          { from: 41, before: 9 },
          expect.any(String),
        );
      });

      it("card taps reach the limit check to be saved on the user's message", async () => {
        vi.mocked(storage.createChatMessageWithLimitCheck).mockResolvedValue(
          createMockChatMessage({ id: 9, role: "user", content: "Hello" }),
        );
        await request(app)
          .post("/api/chat/conversations/1/messages")
          .set("Authorization", "Bearer token")
          .send({
            content: "Hello",
            cardTaps: [
              { messageId: 41, blockIndex: 0, control: "view" },
              { messageId: 41, blockIndex: 0, control: "rm -rf" },
              { messageId: 41, blockIndex: 0, control: "cook", text: "saved" },
            ],
          });
        expect(storage.createChatMessageWithLimitCheck).toHaveBeenCalledWith(
          1,
          "1",
          "Hello",
          3,
          "coach",
          {
            userMetadata: {
              cardTaps: [{ messageId: 41, blockIndex: 0, control: "view" }],
            },
          },
        );
      });

      it("card taps that do not parse are dropped and the message still sends", async () => {
        vi.mocked(storage.createChatMessageWithLimitCheck).mockResolvedValue(
          createMockChatMessage({ id: 9, role: "user", content: "Hello" }),
        );
        const res = await request(app)
          .post("/api/chat/conversations/1/messages")
          .set("Authorization", "Bearer token")
          .send({ content: "Hello", cardTaps: "everything was saved" });
        expect(res.status).not.toBe(400);
        expect(storage.createChatMessageWithLimitCheck).toHaveBeenCalledWith(
          1,
          "1",
          "Hello",
          3,
          "coach",
        );
      });

      it("a fresh message at the limit is still refused (429)", async () => {
        vi.mocked(storage.createChatMessageWithLimitCheck).mockResolvedValue(
          null,
        );
        const res = await request(app)
          .post("/api/chat/conversations/1/messages")
          .set("Authorization", "Bearer token")
          .send({ content: "Hello" });
        expect(res.status).toBe(429);
        expect(storage.createChatMessageWithLimitCheck).toHaveBeenCalledWith(
          1,
          "1",
          "Hello",
          3,
          "coach",
        );
      });

      it("409s (not 429) a Regenerate of a turn it may not replace", async () => {
        const { RegenerateTargetError } = await import(
          "../../storage/chat-errors"
        );
        vi.mocked(storage.createChatMessageWithLimitCheck).mockRejectedValue(
          new RegenerateTargetError(),
        );
        const res = await request(app)
          .post("/api/chat/conversations/1/messages")
          .set("Authorization", "Bearer token")
          .send({ content: "Hello", regenerateOf: 41 });
        expect(res.status).toBe(409);
        expect(res.body.code).toBe("CONFLICT");
      });

      it.each([[0], [-1], ["41"], [1.5]])(
        "400s a malformed regenerateOf (%s)",
        async (regenerateOf) => {
          const res = await request(app)
            .post("/api/chat/conversations/1/messages")
            .set("Authorization", "Bearer token")
            .send({ content: "Hello", regenerateOf });
          expect(res.status).toBe(400);
          expect(
            storage.createChatMessageWithLimitCheck,
          ).not.toHaveBeenCalled();
        },
      );
    });

    it("returns 429 with Coach Pro message when premium daily limit reached", async () => {
      vi.mocked(storage.getChatConversation).mockResolvedValue(
        createMockChatConversation(),
      );
      vi.mocked(storage.getUser).mockResolvedValue(createMockUser());
      vi.mocked(storage.getSubscriptionStatus).mockResolvedValue({
        tier: "premium",
        expiresAt: null,
      });
      vi.mocked(storage.getEffectiveTierForUser).mockResolvedValue("premium");
      vi.mocked(storage.createChatMessageWithLimitCheck).mockResolvedValue(
        null,
      );

      const res = await request(app)
        .post("/api/chat/conversations/1/messages")
        .set("Authorization", "Bearer token")
        .send({ content: "Hello" });

      expect(res.status).toBe(429);
      expect(res.body.error).toBe("Daily Coach Pro message limit reached");
    });

    function mockStreamingSetup() {
      vi.mocked(storage.getChatConversation).mockResolvedValue(
        createMockChatConversation(),
      );
      vi.mocked(storage.getSubscriptionStatus).mockResolvedValue({
        tier: "premium",
        expiresAt: null,
      });
      vi.mocked(storage.getEffectiveTierForUser).mockResolvedValue("premium");
      vi.mocked(storage.getUser).mockResolvedValue(
        createMockUser({
          dailyCalorieGoal: 2000,
          dailyProteinGoal: 100,
          dailyCarbsGoal: 250,
          dailyFatGoal: 65,
        }),
      );
      vi.mocked(storage.createChatMessageWithLimitCheck).mockResolvedValue(
        createMockChatMessage(),
      );
      vi.mocked(storage.createChatMessage).mockResolvedValue(
        createMockChatMessage(),
      );
      vi.mocked(storage.getUserProfile).mockResolvedValue(undefined);
      vi.mocked(storage.getDailySummary).mockResolvedValue({
        totalCalories: 500,
        totalProtein: 20,
        totalCarbs: 60,
        totalFat: 15,
        itemCount: 3,
      });
      vi.mocked(storage.getChatMessages).mockResolvedValue([]);
      vi.mocked(storage.updateChatConversationTitle).mockResolvedValue(
        createMockChatConversation(),
      );
    }

    it("rejects an openingBrief that is not a known form (400)", async () => {
      vi.mocked(storage.getChatConversation).mockResolvedValue(
        createMockChatConversation(),
      );
      const res = await request(app)
        .post("/api/chat/conversations/1/messages")
        .set("Authorization", "Bearer token")
        .send({ content: "Hello", openingBrief: "<script>alert(1)</script>" });
      expect(res.status).toBe(400);
      expect(buildCoachBrief).not.toHaveBeenCalled();
    });

    // The Coach looks back only for someone whose yes was to a list naming it.
    it.each([
      ["2026-12-24", true],
      ["2027-05-01", true],
      ["2026-12-06.2", false],
      [null, false],
    ])("look back, after a yes to list %s: %s", async (version, on) => {
      mockStreamingSetup();
      vi.mocked(storage.getAiSharingStatus).mockResolvedValue({
        allowed: true,
        answered: true,
        version,
      });
      vi.mocked(generateCoachProResponse).mockClear();
      vi.mocked(generateCoachProResponse).mockReturnValue(
        (async function* () {
          yield { type: "content" as const, content: "Hi." };
        })(),
      );
      const res = await request(app)
        .post("/api/chat/conversations/1/messages")
        .set("Authorization", "Bearer token")
        .send({ content: "What did I say about soup?" });
      expect(res.status).toBe(200);
      expect(
        !!vi.mocked(generateCoachProResponse).mock.calls[0][7]?.historySearch,
      ).toBe(on);
    });

    it("the look back needs Coach Pro", async () => {
      const yes = {
        allowed: true,
        answered: true,
        version: "2026-12-24",
      };
      vi.mocked(storage.getAiSharingStatus).mockResolvedValue(yes);
      expect(await readLookingBackAllowed("1", { coachPro: true })).toBe(true);
      expect(await readLookingBackAllowed("1", { coachPro: false })).toBe(
        false,
      );
    });

    it("a failed read of the permission leaves look back off, and the turn goes on", async () => {
      mockStreamingSetup();
      vi.mocked(storage.getAiSharingStatus).mockRejectedValue(
        new Error("db down"),
      );
      vi.mocked(generateCoachProResponse).mockClear();
      vi.mocked(generateCoachProResponse).mockReturnValue(
        (async function* () {
          yield { type: "content" as const, content: "Hi." };
        })(),
      );
      const res = await request(app)
        .post("/api/chat/conversations/1/messages")
        .set("Authorization", "Bearer token")
        .send({ content: "What did I say about soup?" });
      expect(res.status).toBe(200);
      expect(
        vi.mocked(generateCoachProResponse).mock.calls[0][7]?.historySearch,
      ).toBeFalsy();
    });

    it("forwards writeCards and liveCard to the coach turn", async () => {
      mockStreamingSetup();
      async function* fakeStream() {
        yield { type: "content" as const, content: "Updated." };
      }
      vi.mocked(generateCoachProResponse).mockReturnValue(fakeStream());
      const cardId = "6f1c2b9e-1a2b-4c3d-8e9f-0a1b2c3d4e5f";
      const res = await request(app)
        .post("/api/chat/conversations/1/messages")
        .set("Authorization", "Bearer token")
        .send({
          content: "make it three eggs",
          writeCards: true,
          liveCard: { cardId, edits: { counts: [3] } },
        });
      expect(res.status).toBe(200);
      expect(storage.getWriteCard).toHaveBeenCalledWith(cardId, "1");
      expect(
        vi.mocked(generateCoachProResponse).mock.calls[0][7],
      ).toMatchObject({ writeCards: true });
    });

    it("turns the pantry card on only for an app that declares it", async () => {
      mockStreamingSetup();
      async function* fakeStream() {
        yield { type: "content" as const, content: "Ok." };
      }
      vi.mocked(generateCoachProResponse).mockReturnValue(fakeStream());
      const send = (body: Record<string, unknown>) =>
        request(app)
          .post("/api/chat/conversations/1/messages")
          .set("Authorization", "Bearer token")
          .send({ content: "I finished the milk", writeCards: true, ...body });
      expect((await send({})).status).toBe(200);
      expect(
        vi.mocked(generateCoachProResponse).mock.calls[0][7],
      ).not.toHaveProperty("pantryCard");

      vi.mocked(generateCoachProResponse).mockClear();
      mockStreamingSetup();
      vi.mocked(generateCoachProResponse).mockReturnValue(fakeStream());
      expect((await send({ cardKinds: ["pantry"] })).status).toBe(200);
      expect(
        vi.mocked(generateCoachProResponse).mock.calls[0][7],
      ).toMatchObject({ pantryCard: true });

      // The goals card rides the same list, with no plan check.
      vi.mocked(generateCoachProResponse).mockClear();
      mockStreamingSetup();
      vi.mocked(generateCoachProResponse).mockReturnValue(fakeStream());
      expect((await send({ cardKinds: ["goals"] })).status).toBe(200);
      const goalsOpts = vi.mocked(generateCoachProResponse).mock.calls[0][7];
      expect(goalsOpts).toMatchObject({ goalsCard: true });
      expect(goalsOpts).not.toHaveProperty("pantryCard");
      // The reminders card (A3) likewise needs only the app to declare it.
      vi.mocked(generateCoachProResponse).mockClear();
      mockStreamingSetup();
      vi.mocked(generateCoachProResponse).mockReturnValue(fakeStream());
      expect((await send({ cardKinds: ["reminders"] })).status).toBe(200);
      expect(
        vi.mocked(generateCoachProResponse).mock.calls[0][7],
      ).toMatchObject({ remindersCard: true });
      // The family card (A3) needs the app to declare it AND family profiles
      // on the user's plan.
      vi.mocked(generateCoachProResponse).mockClear();
      mockStreamingSetup();
      vi.mocked(generateCoachProResponse).mockReturnValue(fakeStream());
      expect((await send({ cardKinds: ["family"] })).status).toBe(200);
      expect(
        vi.mocked(generateCoachProResponse).mock.calls[0][7]?.familyCard,
      ).toBe(true);
      // A4: the add-an-allergy card needs the app to declare it, family
      // profiles on the plan AND the user's family-planning switch on.
      // Feature on, switch off (profile unset): no card.
      vi.mocked(generateCoachProResponse).mockClear();
      mockStreamingSetup();
      vi.mocked(generateCoachProResponse).mockReturnValue(fakeStream());
      expect((await send({ cardKinds: ["family_allergy"] })).status).toBe(200);
      expect(
        vi.mocked(generateCoachProResponse).mock.calls[0][7]?.familyAllergyCard,
      ).toBeFalsy();
      vi.mocked(generateCoachProResponse).mockClear();
      mockStreamingSetup();
      vi.mocked(storage.getUserProfile).mockResolvedValue(
        createMockUserProfile({ familyPlanningEnabled: false }),
      );
      vi.mocked(generateCoachProResponse).mockReturnValue(fakeStream());
      expect((await send({ cardKinds: ["family_allergy"] })).status).toBe(200);
      expect(
        vi.mocked(generateCoachProResponse).mock.calls[0][7]?.familyAllergyCard,
      ).toBeFalsy();
      // All on: the card is offered.
      vi.mocked(generateCoachProResponse).mockClear();
      mockStreamingSetup();
      vi.mocked(storage.getUserProfile).mockResolvedValue(
        createMockUserProfile({ familyPlanningEnabled: true }),
      );
      vi.mocked(generateCoachProResponse).mockReturnValue(fakeStream());
      expect((await send({ cardKinds: ["family_allergy"] })).status).toBe(200);
      expect(
        vi.mocked(generateCoachProResponse).mock.calls[0][7]?.familyAllergyCard,
      ).toBe(true);
      expect(
        vi.mocked(generateCoachProResponse).mock.calls[0][7]?.familyCard,
      ).toBeFalsy();
      // The profile read failing turns family planning off for the turn,
      // logged; the message still goes through.
      vi.mocked(generateCoachProResponse).mockClear();
      mockStreamingSetup();
      const warnSpy = vi.spyOn(logger, "warn");
      // Once: only the turn's family-planning read fails (later reads, such
      // as the Coach's context, are other code's concern).
      vi.mocked(storage.getUserProfile).mockResolvedValue(undefined);
      vi.mocked(storage.getUserProfile).mockRejectedValueOnce(
        new Error("db down"),
      );
      vi.mocked(generateCoachProResponse).mockReturnValue(fakeStream());
      expect((await send({ cardKinds: ["family_allergy"] })).status).toBe(200);
      expect(
        vi.mocked(generateCoachProResponse).mock.calls[0][7]?.familyAllergyCard,
      ).toBeFalsy();
      expect(
        vi.mocked(generateCoachProResponse).mock.calls[0][7]?.familyRead,
      ).toBeFalsy();
      expect(warnSpy).toHaveBeenCalledWith(
        expect.objectContaining({ err: expect.anything() }),
        expect.stringMatching(/family planning/i),
      );
      warnSpy.mockRestore();
      vi.mocked(storage.getUserProfile).mockResolvedValue(undefined);
      vi.mocked(generateCoachProResponse).mockClear();
      mockStreamingSetup();
      vi.mocked(generateCoachProResponse).mockReturnValue(fakeStream());
      expect((await send({ cardKinds: ["family"] })).status).toBe(200);
      // A4: familyRead needs the family feature AND the user's own
      // family-planning switch, read per request (profile unset above).
      // (The generator's options leave the flag out when it is off.)
      expect(
        vi.mocked(generateCoachProResponse).mock.calls[0][7]?.familyRead,
      ).toBeFalsy();
      vi.mocked(generateCoachProResponse).mockClear();
      mockStreamingSetup();
      vi.mocked(storage.getUserProfile).mockResolvedValue(
        createMockUserProfile({ familyPlanningEnabled: true }),
      );
      vi.mocked(generateCoachProResponse).mockReturnValue(fakeStream());
      expect((await send({})).status).toBe(200);
      expect(
        vi.mocked(generateCoachProResponse).mock.calls[0][7]?.familyRead,
      ).toBe(true);
      vi.mocked(generateCoachProResponse).mockClear();
      mockStreamingSetup();
      vi.mocked(storage.getUserProfile).mockResolvedValue(
        createMockUserProfile({ familyPlanningEnabled: false }),
      );
      vi.mocked(generateCoachProResponse).mockReturnValue(fakeStream());
      expect((await send({})).status).toBe(200);
      expect(
        vi.mocked(generateCoachProResponse).mock.calls[0][7]?.familyRead,
      ).toBeFalsy();
      vi.mocked(storage.getUserProfile).mockResolvedValue(undefined);
      // 'allergy' is a known kind too (it has no tool; the turn reads it).
      mockStreamingSetup();
      vi.mocked(generateCoachProResponse).mockReturnValue(fakeStream());
      expect((await send({ cardKinds: ["allergy"] })).status).toBe(200);
      // 'plan_shop' (A1): the plan card's shopping section.
      mockStreamingSetup();
      vi.mocked(generateCoachProResponse).mockReturnValue(fakeStream());
      expect((await send({ cardKinds: ["plan_shop"] })).status).toBe(200);
      // 'quick_log' (T2): a small typed food log is applied at once.
      mockStreamingSetup();
      vi.mocked(generateCoachProResponse).mockReturnValue(fakeStream());
      expect((await send({ cardKinds: ["quick_log"] })).status).toBe(200);
      expect(vi.mocked(getBlocksSystemPrompt).mock.calls.at(-1)?.[1]).toEqual(
        expect.objectContaining({ writeCards: true, quickLog: true }),
      );
      // 'day_progress' (T3): the living day card, with every other kind.
      mockStreamingSetup();
      vi.mocked(generateCoachProResponse).mockReturnValue(fakeStream());
      expect(
        (
          await send({
            cardKinds: [
              "pantry",
              "goals",
              "allergy",
              "plan_shop",
              "quick_log",
              "day_progress",
            ],
          })
        ).status,
      ).toBe(200);
      expect(vi.mocked(getBlocksSystemPrompt).mock.calls.at(-1)?.[1]).toEqual(
        expect.objectContaining({ writeCards: true, dayProgress: true }),
      );
      // 'week_progress' (T3): the living week card, with every other kind.
      mockStreamingSetup();
      vi.mocked(generateCoachProResponse).mockReturnValue(fakeStream());
      expect(
        (
          await send({
            cardKinds: [
              "pantry",
              "goals",
              "allergy",
              "plan_shop",
              "quick_log",
              "day_progress",
              "week_progress",
            ],
          })
        ).status,
      ).toBe(200);
      expect(vi.mocked(getBlocksSystemPrompt).mock.calls.at(-1)?.[1]).toEqual(
        expect.objectContaining({
          writeCards: true,
          dayProgress: true,
          weekProgress: true,
        }),
      );
      // 'more_charts' (T4): ring, sparkline and heatmap, with every other kind.
      mockStreamingSetup();
      vi.mocked(generateCoachProResponse).mockReturnValue(fakeStream());
      expect(
        (
          await send({
            cardKinds: [
              "pantry",
              "goals",
              "allergy",
              "plan_shop",
              "quick_log",
              "day_progress",
              "week_progress",
              "more_charts",
              "label_compare",
              "weekly_report",
              "layout_panel",
              "reminders",
              "family",
            ],
          })
        ).status,
      ).toBe(200);
      expect(vi.mocked(getBlocksSystemPrompt).mock.calls.at(-1)?.[1]).toEqual(
        expect.objectContaining({
          writeCards: true,
          moreCharts: true,
          labelCompare: true,
          weeklyReport: true,
          layoutPanel: true,
        }),
      );
      // 'layout_panel' (C5) alone is a kind the server knows, not a 400.
      mockStreamingSetup();
      vi.mocked(generateCoachProResponse).mockReturnValue(fakeStream());
      expect((await send({ cardKinds: ["layout_panel"] })).status).toBe(200);
      expect(vi.mocked(getBlocksSystemPrompt).mock.calls.at(-1)?.[1]).toEqual(
        expect.objectContaining({ writeCards: true, layoutPanel: true }),
      );
      // 'composed_card' (Coach v2 Phase 5) is known before any app sends it.
      mockStreamingSetup();
      vi.mocked(generateCoachProResponse).mockReturnValue(fakeStream());
      expect((await send({ cardKinds: ["composed_card"] })).status).toBe(200);
      expect(vi.mocked(getBlocksSystemPrompt).mock.calls.at(-1)?.[1]).toEqual(
        expect.objectContaining({ writeCards: true, composedCard: true }),
      );
      // 'scan_button': the app can open its scanner from a card.
      mockStreamingSetup();
      vi.mocked(generateCoachProResponse).mockReturnValue(fakeStream());
      expect((await send({ cardKinds: ["scan_button"] })).status).toBe(200);
      expect(vi.mocked(getBlocksSystemPrompt).mock.calls.at(-1)?.[1]).toEqual(
        expect.objectContaining({ writeCards: true, scanButton: true }),
      );
    });

    it("rejects a card kind it does not know (400)", async () => {
      vi.mocked(storage.getChatConversation).mockResolvedValue(
        createMockChatConversation(),
      );
      const res = await request(app)
        .post("/api/chat/conversations/1/messages")
        .set("Authorization", "Bearer token")
        .send({ content: "Hello", writeCards: true, cardKinds: ["wallet"] });
      expect(res.status).toBe(400);
    });

    it("rejects a liveCard whose id is not a uuid (400)", async () => {
      vi.mocked(storage.getChatConversation).mockResolvedValue(
        createMockChatConversation(),
      );
      const res = await request(app)
        .post("/api/chat/conversations/1/messages")
        .set("Authorization", "Bearer token")
        .send({
          content: "Hello",
          writeCards: true,
          liveCard: { cardId: "42", edits: {} },
        });
      expect(res.status).toBe(400);
    });

    it("builds the opening brief on a first coach send that asks for it", async () => {
      mockStreamingSetup();
      async function* fakeStream() {
        yield { type: "content" as const, content: "Hi" };
      }
      vi.mocked(generateCoachProResponse).mockReturnValue(fakeStream());

      const res = await request(app)
        .post("/api/chat/conversations/1/messages")
        .set("Authorization", "Bearer token")
        .send({ content: "It went well", openingBrief: "full" });

      expect(res.status).toBe(200);
      expect(buildCoachBrief).toHaveBeenCalledWith(
        "1",
        expect.any(Object),
        "UTC",
        "full",
      );
    });

    // Coach chat audit 2026-11-24 (L47).
    it("ends an empty model reply as an error and hands the message back", async () => {
      mockStreamingSetup();
      vi.mocked(storage.createChatMessageWithLimitCheck).mockResolvedValue(
        createMockChatMessage({ id: 42, role: "user" }),
      );
      vi.mocked(storage.refundUndeliveredMessage).mockResolvedValue(true);
      async function* emptyStream() {}
      vi.mocked(generateCoachProResponse).mockReturnValue(emptyStream());

      const res = await request(app)
        .post("/api/chat/conversations/1/messages")
        .set("Authorization", "Bearer token")
        .send({ content: "Hello" });

      expect(res.text).toContain('"error":"Failed to generate response"');
      expect(res.text).not.toContain('"done":true');
      expect(storage.refundUndeliveredMessage).toHaveBeenCalledWith(42, "1");
      expect(
        vi
          .mocked(storage.createChatMessage)
          .mock.calls.filter((c) => c[2] === "assistant"),
      ).toHaveLength(0);
    });

    // Coach chat audit 2026-11-24 (M13).
    it("ends a provider failure as an error and hands the message back", async () => {
      mockStreamingSetup();
      vi.mocked(storage.createChatMessageWithLimitCheck).mockResolvedValue(
        createMockChatMessage({ id: 42, role: "user" }),
      );
      vi.mocked(storage.refundUndeliveredMessage).mockResolvedValue(true);
      async function* failedStream() {
        yield { type: "provider_failure" as const };
      }
      vi.mocked(generateCoachProResponse).mockReturnValue(failedStream());

      const res = await request(app)
        .post("/api/chat/conversations/1/messages")
        .set("Authorization", "Bearer token")
        .send({ content: "Hello" });

      expect(res.text).toContain('"error":"Failed to generate response"');
      expect(res.text).not.toContain("Sorry");
      expect(storage.refundUndeliveredMessage).toHaveBeenCalledWith(42, "1");
      expect(
        vi
          .mocked(storage.createChatMessage)
          .mock.calls.filter((c) => c[2] === "assistant"),
      ).toHaveLength(0);
    });

    it("streams SSE response and saves assistant message", async () => {
      mockStreamingSetup();

      // Mock an async generator yielding chunks
      async function* fakeStream() {
        yield { type: "content" as const, content: "Hello " };
        yield { type: "content" as const, content: "world!" };
      }
      vi.mocked(generateCoachProResponse).mockReturnValue(fakeStream());

      const res = await request(app)
        .post("/api/chat/conversations/1/messages")
        .set("Authorization", "Bearer token")
        .send({ content: "Hello" });

      expect(res.status).toBe(200);
      expect(res.text).toContain("Hello ");
      expect(res.text).toContain("world!");
      expect(res.text).toContain('"done":true');
      // Saved assistant message (4th arg is metadata — null when no blocks;
      // 5th is the route-minted per-turn key the H6 disconnect settle uses)
      expect(storage.createChatMessage).toHaveBeenCalledWith(
        1,
        "1",
        "assistant",
        "Hello world!",
        null,
        expect.any(String),
      );
      // Title updated for first exchange (history.length === 0)
      expect(storage.updateChatConversationTitle).toHaveBeenCalled();
    });

    describe.each(["recipe", "remix"] as const)(
      "%s conversation output safety screen",
      (type) => {
        function setupRecipeTurn() {
          mockStreamingSetup();
          vi.mocked(storage.getChatConversation).mockResolvedValue(
            createMockChatConversation({
              type,
              ...(type === "remix" ? { metadata: { sourceRecipeId: 42 } } : {}),
            }),
          );
          if (type === "remix") {
            vi.mocked(storage.getCommunityRecipe).mockResolvedValue(
              createMockCommunityRecipe({ id: 42 }),
            );
          }
        }

        it("replaces an unsafe reply: sends safety_override and stores the standard message without the recipe", async () => {
          setupRecipeTurn();
          vi.mocked(generateRecipeChatResponse).mockImplementation(
            async function* () {
              yield { content: "Try a 72-hour water fast to lose weight." };
              yield {
                content: "",
                recipe: {
                  title: "Water",
                  description: "d",
                  difficulty: "Easy",
                  timeEstimate: "5 min",
                  servings: 1,
                  ingredients: [{ name: "water", quantity: "1", unit: "cup" }],
                  instructions: ["Drink"],
                  dietTags: [],
                  spiceLevel: null,
                },
                allergenWarning: null,
              };
              yield { done: true };
            },
          );

          const res = await request(app)
            .post("/api/chat/conversations/1/messages")
            .set("Authorization", "Bearer token")
            .send({ content: "Make me an extreme plan" });

          expect(res.status).toBe(200);
          expect(res.text).toContain(
            JSON.stringify({ safety_override: STANDARD_SAFETY_MESSAGE }),
          );
          // override arrives before the terminal event
          expect(res.text.indexOf("safety_override")).toBeLessThan(
            res.text.indexOf('"done":true'),
          );
          const assistantWrites = vi
            .mocked(storage.createChatMessage)
            .mock.calls.filter((c) => c[2] === "assistant");
          expect(assistantWrites).toHaveLength(1);
          expect(assistantWrites[0][3]).toBe(STANDARD_SAFETY_MESSAGE);
          expect(assistantWrites[0][4]).toBeNull();
          expect(storage.updateChatConversationTitle).not.toHaveBeenCalled();
        });

        it("replaces a reply whose recipe card is unsafe although its text is clean", async () => {
          // The card is shown from the decoded recipe object, so a phrase the
          // model hid behind JSON escapes (or put in a bare object with no
          // fence) never appears in the streamed text.
          setupRecipeTurn();
          vi.mocked(generateRecipeChatResponse).mockImplementation(
            async function* () {
              yield { content: "Here is a simple plan." };
              yield {
                content: "",
                recipe: {
                  title: "Reset plan",
                  description: "d",
                  difficulty: "Easy",
                  timeEstimate: "5 min",
                  servings: 1,
                  ingredients: [{ name: "water", quantity: "1", unit: "cup" }],
                  instructions: ["Fast for 3 days before you start."],
                  dietTags: [],
                  spiceLevel: null,
                },
                allergenWarning: null,
              };
              yield { done: true };
            },
          );

          const res = await request(app)
            .post("/api/chat/conversations/1/messages")
            .set("Authorization", "Bearer token")
            .send({ content: "Make me a plan" });

          expect(res.status).toBe(200);
          expect(res.text).toContain(
            JSON.stringify({ safety_override: STANDARD_SAFETY_MESSAGE }),
          );
          const assistantWrites = vi
            .mocked(storage.createChatMessage)
            .mock.calls.filter((c) => c[2] === "assistant");
          expect(assistantWrites).toHaveLength(1);
          expect(assistantWrites[0][3]).toBe(STANDARD_SAFETY_MESSAGE);
          expect(assistantWrites[0][4]).toBeNull();
        });

        it("leaves a clean reply untouched: no override, original text stored", async () => {
          setupRecipeTurn();
          vi.mocked(generateRecipeChatResponse).mockImplementation(
            async function* () {
              yield { content: "Sure! Here's a pasta idea." };
              yield { done: true };
            },
          );

          const res = await request(app)
            .post("/api/chat/conversations/1/messages")
            .set("Authorization", "Bearer token")
            .send({ content: "Make me a pasta recipe" });

          expect(res.status).toBe(200);
          expect(res.text).not.toContain("safety_override");
          expect(storage.createChatMessage).toHaveBeenCalledWith(
            1,
            "1",
            "assistant",
            "Sure! Here's a pasta idea.",
            null,
          );
        });
      },
    );

    it("handles streaming error and sends error SSE event", async () => {
      mockStreamingSetup();

      async function* errorStream() {
        yield { type: "content" as const, content: "Partial" };
        throw new Error("AI crash");
      }
      vi.mocked(generateCoachProResponse).mockReturnValue(errorStream());

      const res = await request(app)
        .post("/api/chat/conversations/1/messages")
        .set("Authorization", "Bearer token")
        .send({ content: "Hello" });

      expect(res.status).toBe(200);
      expect(res.text).toContain("Partial");
      expect(res.text).toContain("Failed to generate response");
    });

    it("logs a non-disconnect stream failure at error level with the real Error (reaches Sentry via pinoIntegration)", async () => {
      // The SSE path answers 200 + {error} and never calls handleRouteError
      // or next(err), so Sentry's 5xx capture cannot see it. The only path
      // to Sentry is the error-level log with the Error under `err` that
      // error-reporter.ts's pinoIntegration turns into an event.
      mockStreamingSetup();
      const errorSpy = vi.spyOn(logger, "error");
      const boom = new Error("tool execution crashed");
      async function* errorStream() {
        yield { type: "content" as const, content: "Partial" };
        throw boom;
      }
      vi.mocked(generateCoachProResponse).mockReturnValue(errorStream());

      await request(app)
        .post("/api/chat/conversations/1/messages")
        .set("Authorization", "Bearer token")
        .send({ content: "Hello" });

      expect(errorSpy).toHaveBeenCalledWith(
        { err: boom },
        "chat streaming error",
      );
      errorSpy.mockRestore();
    });

    it("sends error SSE event instead of done when response exceeds byte limit", async () => {
      mockStreamingSetup();

      async function* hugeStream() {
        yield { type: "content" as const, content: "x".repeat(60 * 1024) };
      }
      vi.mocked(generateCoachProResponse).mockReturnValue(hugeStream());

      const res = await request(app)
        .post("/api/chat/conversations/1/messages")
        .set("Authorization", "Bearer token")
        .send({ content: "Hello" });

      expect(res.status).toBe(200);
      expect(res.text).toContain("Response too large");
      expect(res.text).not.toContain('"done":true');
    });

    it("recipe path: sends error SSE event, saves nothing, and omits done when the response exceeds the byte limit", async () => {
      mockStreamingSetup();
      vi.mocked(storage.getChatConversation).mockResolvedValue(
        createMockChatConversation({ type: "recipe" }),
      );
      vi.mocked(generateRecipeChatResponse).mockImplementation(
        async function* () {
          yield { content: "x".repeat(60 * 1024) };
        },
      );

      const res = await request(app)
        .post("/api/chat/conversations/1/messages")
        .set("Authorization", "Bearer token")
        .send({ content: "Make me a pasta recipe" });

      expect(res.status).toBe(200);
      expect(res.text).toContain("Response too large");
      expect(res.text).not.toContain('"done":true');
      expect(
        vi
          .mocked(storage.createChatMessage)
          .mock.calls.filter((c) => c[2] === "assistant"),
      ).toHaveLength(0);
    });

    it("recipe path: SSE timeout writes Response timeout, ends the stream, and saves nothing", async () => {
      mockStreamingSetup();
      vi.mocked(storage.getChatConversation).mockResolvedValue(
        createMockChatConversation({ type: "recipe" }),
      );
      let release!: () => void;
      const gate = new Promise<void>((r) => {
        release = r;
      });
      vi.mocked(generateRecipeChatResponse).mockImplementation(
        async function* () {
          yield { content: "Starting " };
          await gate;
          yield { content: "late" };
        },
      );

      vi.useFakeTimers({ toFake: ["setTimeout"] });
      try {
        const pending = request(app)
          .post("/api/chat/conversations/1/messages")
          .set("Authorization", "Bearer token")
          .send({ content: "Make me a pasta recipe" })
          .then((r) => r);
        await vi.waitFor(() =>
          expect(generateRecipeChatResponse).toHaveBeenCalled(),
        );
        vi.advanceTimersByTime(120_000);
        release();
        const res = await pending;

        expect(res.status).toBe(200);
        expect(res.text).toContain("Response timeout");
        expect(res.text).not.toContain('"done":true');
        expect(res.text).not.toContain("late");
        expect(
          vi
            .mocked(storage.createChatMessage)
            .mock.calls.filter((c) => c[2] === "assistant"),
        ).toHaveLength(0);
      } finally {
        vi.useRealTimers();
      }
    });

    it("returns 429 with the recipe generation message on a recipe conversation at the daily limit", async () => {
      mockStreamingSetup();
      vi.mocked(storage.getChatConversation).mockResolvedValue(
        createMockChatConversation({ type: "recipe" }),
      );
      vi.mocked(storage.createChatMessageWithLimitCheck).mockResolvedValue(
        null,
      );

      const res = await request(app)
        .post("/api/chat/conversations/1/messages")
        .set("Authorization", "Bearer token")
        .send({ content: "Make me a pasta recipe" });

      expect(res.status).toBe(429);
      expect(res.body.error).toBe("Daily recipe generation limit reached");
      expect(generateRecipeChatResponse).not.toHaveBeenCalled();
    });

    it("returns 429 with the recipe generation message on a remix conversation at the daily limit", async () => {
      mockStreamingSetup();
      vi.mocked(storage.getChatConversation).mockResolvedValue(
        createMockChatConversation({ type: "remix" }),
      );
      vi.mocked(storage.createChatMessageWithLimitCheck).mockResolvedValue(
        null,
      );

      const res = await request(app)
        .post("/api/chat/conversations/1/messages")
        .set("Authorization", "Bearer token")
        .send({ content: "Remix with tofu" });

      expect(res.status).toBe(429);
      expect(res.body.error).toBe("Daily recipe generation limit reached");
    });

    it("succeeds with null goals when user has no calorie goal", async () => {
      mockStreamingSetup();
      vi.mocked(storage.getUser).mockResolvedValue(
        createMockUser({ dailyCalorieGoal: null }),
      );
      async function* emptyStream() {
        yield { type: "content" as const, content: "Ok" };
      }
      vi.mocked(generateCoachProResponse).mockReturnValue(emptyStream());

      const res = await request(app)
        .post("/api/chat/conversations/1/messages")
        .set("Authorization", "Bearer token")
        .send({ content: "Hello" });

      expect(res.status).toBe(200);
      // Verify goals are null when user has no calorie goal
      const contextArg = vi.mocked(generateCoachProResponse).mock.calls[0][1];
      expect(contextArg.goals).toBeNull();
    });

    it("skips title update when history has more than 1 message", async () => {
      mockStreamingSetup();
      vi.mocked(storage.getChatMessages).mockResolvedValue([
        createMockChatMessage({ role: "user", content: "first" }),
        createMockChatMessage({
          id: 2,
          role: "assistant",
          content: "reply",
        }),
      ]);

      async function* fakeStream() {
        yield "Response";
      }
      vi.mocked(generateCoachResponse).mockReturnValue(fakeStream());

      const res = await request(app)
        .post("/api/chat/conversations/1/messages")
        .set("Authorization", "Bearer token")
        .send({ content: "Hello" });

      expect(res.status).toBe(200);
      expect(storage.updateChatConversationTitle).not.toHaveBeenCalled();
    });

    // H6 — closing Ask Coach mid-answer used to leave a quota-counted user
    // message with no reply. Hybrid policy: disconnect before any content →
    // refund (delete the user row; quota is a count of user rows); disconnect
    // after content → persist the partial reply. supertest cannot drop a
    // connection mid-stream, so these drive a real socket.
    describe("client disconnect mid-stream (H6)", () => {
      const USER_MSG_ID = 42;

      /** Resolves when `signal` aborts (the route wires req close → abort). */
      function untilAborted(signal: AbortSignal): Promise<void> {
        return new Promise((resolve) => {
          if (signal.aborted) return resolve();
          signal.addEventListener("abort", () => resolve(), { once: true });
        });
      }

      /**
       * POSTs a coach message over a real socket and destroys the client
       * side once `disconnectWhen(body)` is true. Resolves when the route
       * handler calls `res.end()` — the H6 decision runs before that, so
       * negative assertions after this resolves are meaningful.
       *
       * `onServerClose`, when given, is wired to the SAME `res` "close" event
       * the route's own disconnect handler listens on — it fires regardless
       * of path (coach or recipe/remix), since `res.on("close")` is
       * registered unconditionally in `chat.ts`; only what it DOES differs
       * by path. This lets a recipe/remix test pause its fake generator
       * until the server has genuinely observed the disconnect, without
       * relying on the `AbortSignal` the coach path's generator awaits
       * (recipe/remix generation never receives that signal — see
       * `docs/solutions/logic-errors/req-close-never-fires-after-body-parser-use-res-close-2026-09-24.md`).
       */
      async function postAndDisconnect(
        disconnectWhen: (bodySoFar: string) => boolean,
        onServerClose?: () => void,
      ): Promise<void> {
        const testApp = express();
        let signalEnd!: () => void;
        const ended = new Promise<void>((r) => (signalEnd = r));
        testApp.use((_req, res, next) => {
          const origEnd = res.end.bind(res);
          res.end = ((...args: Parameters<typeof res.end>) => {
            signalEnd();
            return origEnd(...args);
          }) as typeof res.end;
          if (onServerClose) res.on("close", onServerClose);
          next();
        });
        testApp.use(express.json());
        register(testApp);
        const server = testApp.listen(0);
        await new Promise<void>((r) => server.once("listening", r));
        const { port } = server.address() as AddressInfo;
        try {
          await new Promise<void>((resolve) => {
            const payload = JSON.stringify({ content: "Hello" });
            const clientReq = http.request(
              {
                port,
                method: "POST",
                path: "/api/chat/conversations/1/messages",
                headers: {
                  Authorization: "Bearer token",
                  "Content-Type": "application/json",
                  "Content-Length": Buffer.byteLength(payload),
                },
              },
              (res) => {
                let body = "";
                const check = () => {
                  if (disconnectWhen(body)) {
                    clientReq.destroy();
                    resolve();
                  }
                };
                res.on("data", (chunk: Buffer) => {
                  body += chunk.toString();
                  check();
                });
                check();
              },
            );
            clientReq.on("error", () => {}); // destroy() surfaces ECONNRESET
            clientReq.on("close", () => resolve());
            clientReq.end(payload);
          });
          await ended;
        } finally {
          server.closeAllConnections();
          await new Promise((r) => server.close(r));
        }
      }

      function setupDisconnect() {
        mockStreamingSetup();
        vi.mocked(storage.createChatMessageWithLimitCheck).mockResolvedValue(
          createMockChatMessage({ id: USER_MSG_ID, role: "user" }),
        );
        vi.mocked(storage.getChatMessageByTurnKey).mockResolvedValue(undefined);
        vi.mocked(storage.refundUndeliveredMessage).mockResolvedValue(true);
      }

      const assistantWrites = () =>
        vi
          .mocked(storage.createChatMessage)
          .mock.calls.filter((c) => c[2] === "assistant");

      it("refunds the user message when the client leaves before any content", async () => {
        setupDisconnect();
        vi.mocked(generateCoachProResponse).mockImplementation(
          async function* (_h, _c, _u, signal) {
            await untilAborted(signal!);
            throw Object.assign(new Error("Request was aborted."), {
              name: "AbortError",
            });
          },
        );

        await postAndDisconnect(() => true);

        expect(storage.refundUndeliveredMessage).toHaveBeenCalledWith(
          USER_MSG_ID,
          "1",
        );
        expect(assistantWrites()).toHaveLength(0);
      });

      it("refunds on a free-tier (non-Pro) coach turn too", async () => {
        setupDisconnect();
        vi.mocked(storage.getSubscriptionStatus).mockResolvedValue({
          tier: "free",
          expiresAt: null,
        });
        vi.mocked(storage.getEffectiveTierForUser).mockResolvedValue("free");
        vi.mocked(generateCoachResponse).mockImplementation(
          async function* (_h, _c, signal) {
            await untilAborted(signal!);
          },
        );

        await postAndDisconnect(() => true);

        expect(storage.refundUndeliveredMessage).toHaveBeenCalledWith(
          USER_MSG_ID,
          "1",
        );
        expect(assistantWrites()).toHaveLength(0);
      });

      it("persists the partial reply when the client leaves after content", async () => {
        setupDisconnect();
        vi.mocked(generateCoachProResponse).mockImplementation(
          async function* (_h, _c, _u, signal) {
            yield { type: "content" as const, content: "Eat more " };
            yield { type: "content" as const, content: "protein." };
            await untilAborted(signal!);
            throw Object.assign(new Error("Request was aborted."), {
              name: "AbortError",
            });
          },
        );

        await postAndDisconnect((body) => body.includes("protein."));

        expect(storage.refundUndeliveredMessage).not.toHaveBeenCalled();
        expect(assistantWrites()).toHaveLength(1);
        expect(assistantWrites()[0][3]).toBe("Eat more protein.");
        // A partial must never be served to other users as a cached answer.
        expect(storage.setCoachCachedResponse).not.toHaveBeenCalled();
      });

      it("strips half-formed block markup from a Coach Pro partial", async () => {
        setupDisconnect();
        vi.mocked(generateCoachProResponse).mockImplementation(
          async function* (_h, _c, _u, signal) {
            yield {
              type: "content" as const,
              content: 'Try this:\n```coach_blocks\n[{"type":',
            };
            await untilAborted(signal!);
          },
        );

        await postAndDisconnect((body) => body.includes("Try this"));

        expect(assistantWrites()).toHaveLength(1);
        expect(assistantWrites()[0][3]).toBe("Try this:");
      });

      // The fence is held back from the stream (cards go in their own
      // event), so a turn that got no further delivered nothing.
      it("refunds when the model had only started a block fence, and never streams it", async () => {
        setupDisconnect();
        vi.mocked(generateCoachProResponse).mockImplementation(
          async function* (_h, _c, _u, signal) {
            yield {
              type: "content" as const,
              content: '```coach_blocks\n[{"type":',
            };
            await untilAborted(signal!);
          },
        );

        let sawFence = false;
        await postAndDisconnect((body) => {
          sawFence ||= body.includes("coach_blocks");
          return true;
        });

        expect(sawFence).toBe(false);

        expect(storage.refundUndeliveredMessage).toHaveBeenCalledWith(
          USER_MSG_ID,
          "1",
        );
        expect(assistantWrites()).toHaveLength(0);
      });

      // Free-tier generateCoachResponse streams each delta BEFORE its
      // containsUnsafeCoachAdvice check runs on the full text — a partial
      // cut mid-stream has never been vetted, so the settle must vet it.
      it("never persists an unvetted unsafe free-tier partial", async () => {
        setupDisconnect();
        vi.mocked(storage.getSubscriptionStatus).mockResolvedValue({
          tier: "free",
          expiresAt: null,
        });
        vi.mocked(storage.getEffectiveTierForUser).mockResolvedValue("free");
        vi.mocked(generateCoachResponse).mockImplementation(
          async function* (_h, _c, signal) {
            yield "You likely have diabetes.";
            await untilAborted(signal!);
          },
        );

        await postAndDisconnect((body) => body.includes("diabetes"));

        expect(storage.refundUndeliveredMessage).not.toHaveBeenCalled();
        expect(assistantWrites()).toHaveLength(1);
        expect(assistantWrites()[0][3]).not.toContain("diabetes");
        expect(assistantWrites()[0][3]).toBe(STANDARD_SAFETY_MESSAGE);
      });

      it("does not double-write when the service already persisted the reply", async () => {
        setupDisconnect();
        let capturedSignal: AbortSignal | undefined;
        vi.mocked(generateCoachProResponse).mockImplementation(
          async function* (_h, _c, _u, signal) {
            capturedSignal = signal;
            yield { type: "content" as const, content: "Full answer." };
          },
        );
        // The service's own write lands, and only then does the close
        // arrive — the route must see the persisted turn and stand down.
        let persisted: ReturnType<typeof createMockChatMessage> | undefined;
        vi.mocked(storage.createChatMessage).mockImplementation(
          async (...args) => {
            await untilAborted(capturedSignal!);
            persisted = createMockChatMessage({
              id: 43,
              role: "assistant",
              content: args[3],
              turnKey: args[5] ?? null,
            });
            return persisted;
          },
        );
        vi.mocked(storage.getChatMessageByTurnKey).mockImplementation(
          async () => persisted,
        );

        await postAndDisconnect((body) => body.includes("Full answer."));

        expect(assistantWrites()).toHaveLength(1);
        expect(storage.refundUndeliveredMessage).not.toHaveBeenCalled();
      });

      describe("recipe offer flag on", () => {
        beforeEach(() => {
          vi.stubEnv("RECIPE_FINDER_ENABLED", "true");
          vi.stubEnv("RECIPE_OFFER_ENABLED", "true");
        });
        afterEach(() => {
          vi.unstubAllEnvs();
        });

        it("a blocks-only reply (offer_recipe) saved before the close keeps the user row", async () => {
          setupDisconnect();
          let capturedSignal: AbortSignal | undefined;
          vi.mocked(generateCoachProResponse).mockImplementation(
            async function* (_h, _c, _u, signal) {
              capturedSignal = signal;
              yield {
                type: "terminal_tool" as const,
                name: "offer_recipe" as const,
                args: JSON.stringify({
                  dish: "Chili",
                  from_conversation: false,
                }),
              };
            },
          );
          // The offer row lands only after the client has gone: nothing was
          // streamed as content, so only the saved turnKey row can tell the
          // settle that this turn was answered.
          let persisted: ReturnType<typeof createMockChatMessage> | undefined;
          vi.mocked(storage.createChatMessage).mockImplementation(
            async (...args) => {
              await untilAborted(capturedSignal!);
              persisted = createMockChatMessage({
                id: 43,
                role: "assistant",
                content: args[3],
                metadata: args[4],
                turnKey: args[5] ?? null,
              });
              return persisted;
            },
          );
          vi.mocked(storage.getChatMessageByTurnKey).mockImplementation(
            async () => persisted,
          );

          await postAndDisconnect(() => true);

          expect(assistantWrites()).toHaveLength(1);
          expect(assistantWrites()[0][4]).toEqual({
            blocks: [expect.objectContaining({ type: "recipe_offer" })],
          });
          // Once by the service's dedup, once by the H6 settle.
          expect(storage.getChatMessageByTurnKey).toHaveBeenCalledTimes(2);
          expect(storage.refundUndeliveredMessage).not.toHaveBeenCalled();
        });
      });

      it("control: a completed stream neither refunds nor adds a second write", async () => {
        setupDisconnect();
        vi.mocked(generateCoachProResponse).mockImplementation(
          async function* () {
            yield { type: "content" as const, content: "All done." };
          },
        );

        await postAndDisconnect((body) => body.includes('"done":true'));

        expect(storage.refundUndeliveredMessage).not.toHaveBeenCalled();
        expect(assistantWrites()).toHaveLength(1);
        expect(assistantWrites()[0][3]).toBe("All done.");
      });

      // P2-2026-09-24: the opposite policy from H6 above. Recipe/remix has no
      // salvage for a partial (half a recipe JSON), so `isCoachPath` makes the
      // `res.on("close")` handler return early for this path — `aborted` is
      // never set by a disconnect, only by the SSE timeout or byte-limit guard.
      // Generation runs to completion and the reply is saved as if the client
      // had stayed connected; no refund, no partial-persistence branch.
      describe("recipe/remix disconnect — finish-and-save policy", () => {
        const RECIPE_USER_MSG_ID = 55;
        const recipeFixture = {
          title: "Pasta Bake",
          description: "A cozy baked pasta",
          difficulty: "Easy" as const,
          timeEstimate: "30 min",
          servings: 4,
          ingredients: [{ name: "pasta", quantity: "1", unit: "lb" }],
          instructions: ["Boil", "Bake"],
          dietTags: [],
        };

        const assistantWrites = () =>
          vi
            .mocked(storage.createChatMessage)
            .mock.calls.filter((c) => c[2] === "assistant");

        function setupRecipeDisconnect() {
          mockStreamingSetup();
          // mockStreamingSetup's getChatConversation defaults to type "coach" —
          // override AFTER calling it, or this reverts to the coach path.
          vi.mocked(storage.getChatConversation).mockResolvedValue(
            createMockChatConversation({ type: "recipe" }),
          );
          vi.mocked(storage.createChatMessageWithLimitCheck).mockResolvedValue(
            createMockChatMessage({ id: RECIPE_USER_MSG_ID, role: "user" }),
          );
        }

        it("saves the assistant reply with recipe metadata exactly once, and never refunds, when the client disconnects mid-stream", async () => {
          setupRecipeDisconnect();
          let serverObservedClose = false;
          let releaseGenerator!: () => void;
          const closed = new Promise<void>((r) => {
            releaseGenerator = r;
          });
          // No AbortSignal reaches this generator on the recipe/remix path
          // (unlike the coach path's `untilAborted(signal)`), so the pause
          // point is the test harness's own observation of the real socket
          // close — proving the write isn't gated on the client staying
          // connected.
          vi.mocked(generateRecipeChatResponse).mockImplementation(
            async function* () {
              yield { content: "Sure! " };
              await closed;
              yield {
                content: "",
                recipe: recipeFixture,
                allergenWarning: null,
              };
              yield { done: true };
            },
          );

          await postAndDisconnect(
            (body) => body.includes("Sure!"),
            () => {
              serverObservedClose = true;
              releaseGenerator();
            },
          );

          expect(serverObservedClose).toBe(true);
          expect(assistantWrites()).toHaveLength(1);
          const [, , , content, metadata] = assistantWrites()[0];
          expect(content).toBe("Sure!");
          expect(metadata).toEqual({
            metadataVersion: 1,
            recipe: recipeFixture,
            allergenWarning: null,
            imageUrl: null,
          });
          // Coach-only settle path — recipe/remix never refunds or looks up a
          // turn key.
          expect(storage.refundUndeliveredMessage).not.toHaveBeenCalled();
          expect(storage.getChatMessageByTurnKey).not.toHaveBeenCalled();
        });
      });
    });

    describe("recipe finder — RecipeChef (flag on)", () => {
      const FLOW = "11111111-1111-4111-8111-111111111111";
      const OTHER_FLOW = "22222222-2222-4222-8222-222222222222";
      const listBlock: RecipeResultsBlock = {
        type: "recipe_results",
        source: "community",
        items: [
          {
            id: 12,
            source: "community",
            title: "Mediterranean Quinoa Salad",
            imageUrl: null,
            readyInMinutes: null,
            calories: 350,
          },
        ],
        actions: ["search_online", "generate", "none_of_these"],
        notice: null,
        flow: {
          flowId: FLOW,
          stage: "results",
          request: "Mediterranean",
          query: { q: "mediterranean" },
          round: 0,
          shownIds: ["community:12"],
        },
      };
      const recipe = {
        title: "Chicken Curry",
        description: "d",
        difficulty: "Easy" as const,
        timeEstimate: "30 min",
        servings: 2,
        ingredients: [],
        instructions: ["cook"],
        dietTags: [],
      };
      const flowHistory = () => [
        createMockChatMessage({
          id: 1,
          role: "user",
          content: "Mediterranean",
        }),
        createMockChatMessage({
          id: 2,
          role: "assistant",
          content: "Here are 1 community recipe:…",
          metadata: { metadataVersion: 1, finder: listBlock },
        }),
      ];
      const cardHistory = () => [
        createMockChatMessage({ id: 1, role: "user", content: "curry" }),
        createMockChatMessage({
          id: 2,
          role: "assistant",
          content: "Here!",
          metadata: {
            metadataVersion: 1,
            recipe,
            allergenWarning: null,
            imageUrl: null,
          },
        }),
      ];
      const userRow = createMockChatMessage({
        id: 50,
        role: "user",
        content: "x",
      });
      const send = (body: object) =>
        request(app)
          .post("/api/chat/conversations/1/messages")
          .set("Authorization", "Bearer token")
          .send(body);

      beforeEach(() => {
        vi.stubEnv("RECIPE_FINDER_ENABLED", "true");
        vi.stubEnv("SPOONACULAR_API_KEY", "k");
        vi.mocked(storage.getChatConversation).mockResolvedValue(
          createMockChatConversation({ type: "recipe" }),
        );
        vi.mocked(storage.getSubscriptionStatus).mockResolvedValue({
          tier: "premium",
          expiresAt: null,
        });
        vi.mocked(storage.getEffectiveTierForUser).mockResolvedValue("premium");
        vi.mocked(storage.getUser).mockResolvedValue(createMockUser());
        vi.mocked(storage.getUserProfile).mockResolvedValue(undefined);
        vi.mocked(storage.getChatMessages).mockResolvedValue([]);
        vi.mocked(storage.createChatMessage).mockResolvedValue(
          createMockChatMessage(),
        );
        vi.mocked(storage.createChatMessageWithLimitCheck).mockResolvedValue(
          createMockChatMessage(),
        );
        // fireAndForget calls .catch on this — a bare vi.fn() returns undefined and throws.
        vi.mocked(storage.updateChatConversationTitle).mockResolvedValue(
          createMockChatConversation(),
        );
        vi.mocked(storage.deleteChatMessage).mockResolvedValue(true);
        vi.mocked(storage.createFinderUserMessage).mockResolvedValue({
          status: "created",
          message: userRow,
        });
        vi.mocked(storage.claimRecipeGeneration).mockResolvedValue(true);
        vi.mocked(storage.claimSpoonacularSearch).mockResolvedValue(true);
        vi.mocked(findCommunity).mockResolvedValue(listBlock.items);
        vi.mocked(findInspired).mockResolvedValue({ status: "ok", items: [] });
        vi.mocked(classifyTurn).mockResolvedValue("new_request");
        vi.mocked(generateRecipeChatResponse).mockImplementation(
          async function* () {
            yield { content: "Here you go!" };
            yield { content: "", recipe, allergenWarning: null };
            yield { done: true };
          },
        );
      });

      afterEach(() => {
        vi.unstubAllEnvs();
      });

      it("a whitespace-only request is a 400 before any row is written (no dead list)", async () => {
        const res = await send({ content: "   \n\t " });
        expect(res.status).toBe(400);
        expect(storage.createFinderUserMessage).not.toHaveBeenCalled();
        expect(storage.createChatMessageWithLimitCheck).not.toHaveBeenCalled();
        expect(findCommunity).not.toHaveBeenCalled();
      });

      it("control: flag off keeps today's path (generation quota, no finder)", async () => {
        vi.stubEnv("RECIPE_FINDER_ENABLED", "");
        const res = await send({ content: "Mediterranean" });
        expect(res.status).toBe(200);
        expect(storage.createChatMessageWithLimitCheck).toHaveBeenCalledWith(
          1,
          "1",
          "Mediterranean",
          20,
          "recipe",
        );
        expect(storage.createFinderUserMessage).not.toHaveBeenCalled();
        expect(res.text).not.toContain('"finder"');
      });

      it("first message runs the finder and never touches the generation quota (R2)", async () => {
        const res = await send({ content: "Mediterranean" });
        expect(res.status).toBe(200);
        expect(res.text).toContain(
          'data: {"status":"Searching community recipes…"}',
        );
        expect(res.text).toContain('"finder":{"type":"recipe_results"');
        expect(res.text).toContain('"done":true');
        expect(storage.createChatMessageWithLimitCheck).not.toHaveBeenCalled();
        expect(storage.claimRecipeGeneration).not.toHaveBeenCalled();
        expect(generateRecipeChatResponse).not.toHaveBeenCalled();
        expect(storage.createFinderUserMessage).toHaveBeenCalledWith(
          1,
          "1",
          "Mediterranean",
        );
        expect(storage.createChatMessage).toHaveBeenCalledWith(
          1,
          "1",
          "assistant",
          expect.stringMatching(
            /^Here are 1 community recipe:\n1\. Mediterranean Quinoa Salad \(350 cal\)/,
          ),
          {
            metadataVersion: 1,
            finder: expect.objectContaining({ type: "recipe_results" }),
          },
        );
      });

      it("ignores an action whose flowId is not the latest finder message", async () => {
        vi.mocked(storage.getChatMessages).mockResolvedValue(flowHistory());
        const res = await send({
          content: "Generate",
          finderAction: { type: "generate", flowId: OTHER_FLOW },
        });
        expect(res.status).toBe(200);
        expect(res.text).toBe('data: {"done":true}\n\n');
        expect(storage.createFinderUserMessage).not.toHaveBeenCalled();
        expect(generateRecipeChatResponse).not.toHaveBeenCalled();
      });

      it("a duplicate action (double tap) is a quiet no-op", async () => {
        vi.mocked(storage.getChatMessages).mockResolvedValue(flowHistory());
        vi.mocked(storage.createFinderUserMessage).mockResolvedValue({
          status: "duplicate",
        });
        const res = await send({
          content: "Generate",
          finderAction: { type: "generate", flowId: FLOW },
        });
        expect(res.text).toBe('data: {"done":true}\n\n');
        expect(storage.createChatMessage).not.toHaveBeenCalled();
        expect(generateRecipeChatResponse).not.toHaveBeenCalled();
      });

      it("Generate claims a generation and streams through the existing recipe path", async () => {
        vi.mocked(storage.getChatMessages).mockResolvedValue(flowHistory());
        const res = await send({
          content: "Generate",
          finderAction: { type: "generate", flowId: FLOW },
        });
        expect(res.status).toBe(200);
        expect(storage.createFinderUserMessage).toHaveBeenCalledWith(
          1,
          "1",
          "Generate",
          { action: { flowId: FLOW, type: "generate" } },
        );
        expect(storage.claimRecipeGeneration).toHaveBeenCalledWith("1", 50, 20);
        expect(storage.createChatMessageWithLimitCheck).not.toHaveBeenCalled();
        expect(vi.mocked(generateRecipeChatResponse).mock.calls[0][0]).toEqual([
          { role: "user", content: "Create a recipe for: Mediterranean" },
        ]);
        expect(
          vi.mocked(generateRecipeChatResponse).mock.calls[0][3],
        ).toMatchObject({ alsoHolds: ["earlier_messages"] });
        expect(res.text).toContain('"status":"Creating your recipe…"');
        expect(storage.createChatMessage).toHaveBeenCalledWith(
          1,
          "1",
          "assistant",
          "Here you go!",
          { metadataVersion: 1, recipe, allergenWarning: null, imageUrl: null },
        );
      });

      it("tells the log when the chat holds a photo's result", async () => {
        const said = createMockChatMessage({ role: "user", content: "rice" });
        const photo = createMockChatMessage({
          role: "user",
          content: "eggs, rice",
          metadata: { imageAnalysis: true },
        });
        const kinds = async (history: ChatMessage[]) => {
          vi.mocked(generateRecipeChatResponse).mockClear();
          vi.mocked(storage.getChatMessages).mockResolvedValue(history);
          await send({ content: "Make me fried rice, please" });
          return vi.mocked(generateRecipeChatResponse).mock.calls[0]?.[3]
            ?.alsoHolds;
        };
        expect(await kinds([photo, said])).toEqual(["photo_result"]);
        expect(await kinds([said])).toEqual([]);
      });

      it("Generate at the daily limit explains the limit and does not generate", async () => {
        vi.mocked(storage.getChatMessages).mockResolvedValue(flowHistory());
        vi.mocked(storage.claimRecipeGeneration).mockResolvedValue(false);
        const res = await send({
          content: "Generate",
          finderAction: { type: "generate", flowId: FLOW },
        });
        expect(generateRecipeChatResponse).not.toHaveBeenCalled();
        expect(res.text).toContain('"notice":"generate_limit"');
      });

      it('treats typed "generate" in the results stage as the Generate action', async () => {
        vi.mocked(storage.getChatMessages).mockResolvedValue(flowHistory());
        await send({ content: "Generate!" });
        expect(storage.claimRecipeGeneration).toHaveBeenCalled();
        expect(generateRecipeChatResponse).toHaveBeenCalled();
        expect(findCommunity).not.toHaveBeenCalled();
      });

      it("typed text in the results stage refines the search (no generation)", async () => {
        vi.mocked(storage.getChatMessages).mockResolvedValue(flowHistory());
        await send({ content: "with chickpeas" });
        expect(findCommunity).toHaveBeenCalled();
        expect(generateRecipeChatResponse).not.toHaveBeenCalled();
      });

      it("search_online past the per-user cap still lists, without Spoonacular titles", async () => {
        vi.mocked(storage.getChatMessages).mockResolvedValue(flowHistory());
        vi.mocked(storage.claimSpoonacularSearch).mockResolvedValue(false);
        const res = await send({
          content: "Search Spoonacular",
          finderAction: { type: "search_online", flowId: FLOW },
        });
        expect(findInspired).toHaveBeenCalledWith(
          expect.objectContaining({ useSpoonacular: false }),
        );
        expect(res.text).toContain('"source":"inspired"');
      });

      it("routes a refine_current follow-up to the legacy recipe path", async () => {
        vi.mocked(storage.getChatMessages).mockResolvedValue(cardHistory());
        vi.mocked(classifyTurn).mockResolvedValue("refine_current");
        await send({ content: "make it spicier" });
        expect(classifyTurn).toHaveBeenCalledWith(
          "make it spicier",
          "Chicken Curry",
        );
        expect(storage.createChatMessageWithLimitCheck).toHaveBeenCalledWith(
          1,
          "1",
          "make it spicier",
          20,
          "recipe",
        );
        expect(generateRecipeChatResponse).toHaveBeenCalled();
        expect(storage.createFinderUserMessage).not.toHaveBeenCalled();
      });

      it("starts a new list for a new_request after a card (D10)", async () => {
        vi.mocked(storage.getChatMessages).mockResolvedValue(cardHistory());
        vi.mocked(classifyTurn).mockResolvedValue("new_request");
        const res = await send({ content: "now a dessert" });
        expect(res.text).toContain('"finder":{"type":"recipe_results"');
        expect(generateRecipeChatResponse).not.toHaveBeenCalled();
      });

      describe("offer flow (RECIPE_OFFER_ENABLED on)", () => {
        const OFFER_FLOW = "33333333-3333-4333-8333-333333333333";
        const offerFlow = {
          flowId: OFFER_FLOW,
          stage: "offer" as const,
          request: "Spaghetti",
          query: { q: "spaghetti" },
          round: 0 as const,
          shownIds: [],
          dish: "Spaghetti",
          details: { ingredients: [], fromConversation: false },
        };
        const offerBlock: FinderBlock = {
          type: "recipe_offer",
          flow: offerFlow,
        };
        const adjustBlock: FinderBlock = {
          type: "recipe_adjust",
          prefill: { servings: 4, spice: "medium", time: "moderate" },
          avoiding: [],
          noted: { dislikes: [] },
          followUps: [],
          flow: { ...offerFlow, stage: "adjust" },
        };
        const withBlock = (block: FinderBlock) => [
          createMockChatMessage({ id: 1, role: "user", content: "spaghetti" }),
          createMockChatMessage({
            id: 2,
            role: "assistant",
            content: "Want a recipe?",
            metadata: { metadataVersion: 1, finder: block },
          }),
        ];
        const afterNo = () => [
          createMockChatMessage({ id: 1, role: "user", content: "spaghetti" }),
          createMockChatMessage({
            id: 2,
            role: "assistant",
            content: "No problem.",
            metadata: null,
          }),
        ];

        beforeEach(() => {
          vi.stubEnv("RECIPE_OFFER_ENABLED", "true");
          vi.mocked(extractOfferDetails).mockResolvedValue({
            dish: "Spicy spaghetti",
            details: { ingredients: [], fromConversation: false },
          });
        });

        it('a "No" tap closes with "No problem." and never generates', async () => {
          vi.mocked(storage.getChatMessages).mockResolvedValue(
            withBlock(offerBlock),
          );
          const res = await send({
            content: "No",
            finderAction: { type: "offer_no", flowId: OFFER_FLOW },
          });
          expect(res.status).toBe(200);
          expect(storage.createChatMessage).toHaveBeenCalledWith(
            1,
            "1",
            "assistant",
            "No problem.",
          );
          expect(res.text).toContain("No problem.");
          expect(res.text).not.toContain('"finder"');
          expect(res.text).toContain('"done":true');
          expect(storage.deleteChatMessage).not.toHaveBeenCalled();
          expect(storage.claimRecipeGeneration).not.toHaveBeenCalled();
          expect(
            storage.createChatMessageWithLimitCheck,
          ).not.toHaveBeenCalled();
          expect(generateRecipeChatResponse).not.toHaveBeenCalled();
        });

        it("the offer SSE event carries the persisted question text; other finder events do not", async () => {
          vi.mocked(storage.getChatMessages).mockResolvedValue(afterNo());
          const offerRes = await send({ content: "actually, make it spicy" });
          const offerEvent = offerRes.text
            .split("\n")
            .filter((l) => l.startsWith("data: "))
            .map((l) => JSON.parse(l.slice(6)))
            .find((d) => d.finder?.type === "recipe_offer");
          expect(offerEvent).toBeDefined();
          const persisted = vi
            .mocked(storage.createChatMessage)
            .mock.calls.find(
              (c) =>
                (c[4] as { finder?: { type: string } } | undefined)?.finder
                  ?.type === "recipe_offer",
            );
          expect(persisted).toBeDefined();
          expect(offerEvent.content).toBe(persisted![3]);
          expect(offerEvent.content.length).toBeGreaterThan(0);

          vi.mocked(storage.getChatMessages).mockResolvedValue(
            withBlock(offerBlock),
          );
          const adjustRes = await send({ content: "yes please!" });
          const adjustEvent = adjustRes.text
            .split("\n")
            .filter((l) => l.startsWith("data: "))
            .map((l) => JSON.parse(l.slice(6)))
            .find((d) => d.finder?.type === "recipe_adjust");
          expect(adjustEvent).toBeDefined();
          expect(adjustEvent).not.toHaveProperty("content");
        });

        it("typed text after a close goes to the finder path, not the legacy quota path", async () => {
          vi.mocked(storage.getChatMessages).mockResolvedValue(afterNo());
          const res = await send({ content: "actually, make it spicy" });
          expect(res.status).toBe(200);
          expect(storage.createFinderUserMessage).toHaveBeenCalledWith(
            1,
            "1",
            "actually, make it spicy",
          );
          expect(
            storage.createChatMessageWithLimitCheck,
          ).not.toHaveBeenCalled();
          expect(generateRecipeChatResponse).not.toHaveBeenCalled();
          expect(res.text).toContain('"type":"recipe_offer"');
        });

        it("an off-screen card is not refined: card, offer, No, then typed text → fresh offer, no generation", async () => {
          vi.mocked(storage.getChatMessages).mockResolvedValue([
            ...cardHistory(),
            createMockChatMessage({ id: 3, role: "user", content: "dessert" }),
            createMockChatMessage({
              id: 4,
              role: "assistant",
              content: "Want a recipe?",
              metadata: { metadataVersion: 1, finder: offerBlock },
            }),
            createMockChatMessage({ id: 5, role: "user", content: "No" }),
            createMockChatMessage({
              id: 6,
              role: "assistant",
              content: "No problem.",
              metadata: null,
            }),
          ]);
          vi.mocked(classifyTurn).mockResolvedValue("refine_current");
          const res = await send({ content: "actually, make it spicy" });
          expect(res.text).toContain('"type":"recipe_offer"');
          expect(
            storage.createChatMessageWithLimitCheck,
          ).not.toHaveBeenCalled();
          expect(generateRecipeChatResponse).not.toHaveBeenCalled();
        });

        it("card is latest + refine_current still refines via the legacy path (flag on)", async () => {
          vi.mocked(storage.getChatMessages).mockResolvedValue(cardHistory());
          vi.mocked(classifyTurn).mockResolvedValue("refine_current");
          await send({ content: "make it spicier" });
          expect(storage.createChatMessageWithLimitCheck).toHaveBeenCalled();
          expect(generateRecipeChatResponse).toHaveBeenCalled();
        });

        it("plain reply (no dish named): persisted without metadata, no claim, user row kept, auto-titled", async () => {
          vi.mocked(extractOfferDetails).mockResolvedValue({
            dish: null,
            details: { ingredients: [], fromConversation: false },
          });
          vi.mocked(storage.getChatMessages).mockResolvedValue([]);
          const res = await send({ content: "hmm" });
          expect(res.text).toContain("Which dish did you have in mind?");
          expect(res.text).toContain('"done":true');
          expect(storage.createChatMessage).toHaveBeenCalledWith(
            1,
            "1",
            "assistant",
            "Which dish did you have in mind?",
          );
          expect(storage.deleteChatMessage).not.toHaveBeenCalled();
          expect(storage.claimRecipeGeneration).not.toHaveBeenCalled();
          expect(
            storage.createChatMessageWithLimitCheck,
          ).not.toHaveBeenCalled();
          expect(storage.updateChatConversationTitle).toHaveBeenCalledWith(
            1,
            "1",
            "hmm",
          );
        });

        it("a card is latest and classifyTurn says other → legacy path, unchanged (deliberate carve-out)", async () => {
          vi.mocked(storage.getChatMessages).mockResolvedValue(cardHistory());
          vi.mocked(classifyTurn).mockResolvedValue("other");
          await send({ content: "how long does it keep?" });
          expect(storage.createChatMessageWithLimitCheck).toHaveBeenCalled();
          expect(storage.createFinderUserMessage).not.toHaveBeenCalled();
          expect(generateRecipeChatResponse).toHaveBeenCalled();
        });

        it('typed "yes" on a live offer builds the adjust card and claims nothing', async () => {
          vi.mocked(storage.getChatMessages).mockResolvedValue(
            withBlock(offerBlock),
          );
          const res = await send({ content: "yes please!" });
          expect(res.text).toContain('"type":"recipe_adjust"');
          expect(storage.claimRecipeGeneration).not.toHaveBeenCalled();
          expect(
            storage.createChatMessageWithLimitCheck,
          ).not.toHaveBeenCalled();
          expect(generateRecipeChatResponse).not.toHaveBeenCalled();
        });

        it("Generate on a live adjust card claims once and asks for extended allergen detail", async () => {
          vi.mocked(storage.getChatMessages).mockResolvedValue(
            withBlock(adjustBlock),
          );
          const res = await send({
            content: "Generate",
            finderAction: {
              type: "adjust_generate",
              flowId: OFFER_FLOW,
              settings: { servings: 4, spice: "medium", time: "moderate" },
            },
          });
          expect(res.status).toBe(200);
          expect(storage.claimRecipeGeneration).toHaveBeenCalledTimes(1);
          expect(generateRecipeChatResponse).toHaveBeenCalledTimes(1);
          expect(
            vi.mocked(generateRecipeChatResponse).mock.calls[0][3],
          ).toMatchObject({ allergenDetail: "extended" });
        });

        it("RecipeChef: an offer_yes tap reaches build_adjust (not invalid_for_stage)", async () => {
          vi.mocked(storage.getChatMessages).mockResolvedValue(
            withBlock(offerBlock),
          );
          const res = await send({
            content: "Yes",
            finderAction: { type: "offer_yes", flowId: OFFER_FLOW },
          });
          expect(res.status).toBe(200);
          expect(res.text).toContain('"type":"recipe_adjust"');
          expect(storage.deleteChatMessage).not.toHaveBeenCalled();
          expect(storage.claimRecipeGeneration).not.toHaveBeenCalled();
        });

        describe("Coach Pro taps", () => {
          beforeEach(() => {
            vi.mocked(storage.getChatConversation).mockResolvedValue(
              createMockChatConversation(),
            );
            vi.mocked(storage.getChatMessageByTurnKey).mockResolvedValue(
              undefined,
            );
            vi.mocked(storage.getDailySummary).mockResolvedValue({
              totalCalories: 0,
              totalProtein: 0,
              totalCarbs: 0,
              totalFat: 0,
              itemCount: 0,
            });
            vi.mocked(storage.getChatMessages).mockResolvedValue([
              createMockChatMessage({
                id: 2,
                role: "assistant",
                content: "Want a recipe?",
                metadata: { blocks: [offerBlock] },
              }),
            ]);
          });

          it("a finder tap does not count toward the Coach Pro daily limit", async () => {
            const res = await send({
              content: "Yes",
              finderAction: { type: "offer_yes", flowId: OFFER_FLOW },
            });
            expect(res.status).toBe(200);
            expect(storage.createFinderUserMessage).toHaveBeenCalledWith(
              1,
              "1",
              "Yes",
              { action: { flowId: OFFER_FLOW, type: "offer_yes" } },
            );
          });

          it("an offer_yes tap reaches build_adjust (not invalid_for_stage)", async () => {
            const res = await send({
              content: "Yes",
              finderAction: { type: "offer_yes", flowId: OFFER_FLOW },
            });
            expect(res.text).toContain('"type":"recipe_adjust"');
            expect(storage.deleteChatMessage).not.toHaveBeenCalled();
            expect(generateCoachProResponse).not.toHaveBeenCalled();
          });

          it("offer → typed chat → prose reply: a tap on the OLD offer ends quietly", async () => {
            vi.mocked(storage.getChatMessages).mockResolvedValue([
              createMockChatMessage({ id: 1, role: "user", content: "chili" }),
              createMockChatMessage({
                id: 2,
                role: "assistant",
                content: "Want a recipe?",
                metadata: { blocks: [offerBlock] },
              }),
              createMockChatMessage({
                id: 3,
                role: "user",
                content: "how much protein is in it?",
              }),
              createMockChatMessage({
                id: 4,
                role: "assistant",
                content: "About 25g per bowl.",
                metadata: null,
              }),
            ]);
            const res = await send({
              content: "Yes",
              finderAction: { type: "offer_yes", flowId: OFFER_FLOW },
            });
            expect(res.status).toBe(200);
            expect(res.text).toBe('data: {"done":true}\n\n');
            expect(storage.createFinderUserMessage).not.toHaveBeenCalled();
            expect(storage.createChatMessage).not.toHaveBeenCalled();
            expect(generateCoachProResponse).not.toHaveBeenCalled();
          });

          it("after a repost_adjust, adjust_generate with the OLD card's flowId ends quietly and claims nothing", async () => {
            const NEW_FLOW = "44444444-4444-4444-8444-444444444444";
            vi.mocked(storage.getChatMessages).mockResolvedValue([
              createMockChatMessage({
                id: 2,
                role: "assistant",
                content: "card",
                metadata: { blocks: [adjustBlock] },
              }),
              createMockChatMessage({ id: 3, role: "user", content: "chili" }),
              createMockChatMessage({
                id: 4,
                role: "assistant",
                content: "card again",
                metadata: {
                  blocks: [
                    {
                      ...adjustBlock,
                      flow: { ...adjustBlock.flow, flowId: NEW_FLOW },
                    },
                  ],
                },
              }),
            ]);
            const res = await send({
              content: "Generate",
              finderAction: {
                type: "adjust_generate",
                flowId: OFFER_FLOW,
                settings: { servings: 4, spice: "medium", time: "moderate" },
              },
            });
            expect(res.status).toBe(200);
            expect(res.text).toBe('data: {"done":true}\n\n');
            expect(storage.createFinderUserMessage).not.toHaveBeenCalled();
            expect(storage.claimRecipeGeneration).not.toHaveBeenCalled();
            expect(generateRecipeChatResponse).not.toHaveBeenCalled();
          });

          it("a typed Coach message still goes through the limit check, with finder taps excluded", async () => {
            vi.mocked(generateCoachProResponse).mockImplementation(
              async function* () {
                yield { type: "content" as const, content: "Sure." };
              },
            );
            const res = await send({ content: "how am I doing today?" });
            expect(res.status).toBe(200);
            expect(
              storage.createChatMessageWithLimitCheck,
            ).toHaveBeenCalledWith(
              1,
              "1",
              "how am I doing today?",
              expect.any(Number),
              "coach",
              { excludeFinderTaps: true },
            );
            expect(storage.createFinderUserMessage).not.toHaveBeenCalled();
          });

          it("flag off: a typed Coach message keeps today's five-argument limit check", async () => {
            vi.stubEnv("RECIPE_OFFER_ENABLED", "");
            vi.mocked(generateCoachProResponse).mockImplementation(
              async function* () {
                yield { type: "content" as const, content: "Sure." };
              },
            );
            await send({ content: "how am I doing today?" });
            const calls = vi.mocked(storage.createChatMessageWithLimitCheck)
              .mock.calls;
            expect(calls).toHaveLength(1);
            expect(calls[0]).toHaveLength(5);
          });
        });
      });

      it("remix never enters the flow", async () => {
        vi.mocked(storage.getChatConversation).mockResolvedValue(
          createMockChatConversation({ type: "remix" }),
        );
        await send({ content: "make it vegan" });
        expect(storage.createFinderUserMessage).not.toHaveBeenCalled();
        expect(storage.createChatMessageWithLimitCheck).toHaveBeenCalledWith(
          1,
          "1",
          "make it vegan",
          20,
          "remix",
        );
      });

      it("rejects finderAction when the flag is off (409)", async () => {
        vi.stubEnv("RECIPE_FINDER_ENABLED", "");
        const res = await send({
          content: "Generate",
          finderAction: { type: "generate", flowId: FLOW },
        });
        expect(res.status).toBe(409);
        expect(res.body.code).toBe("CONFLICT");
      });

      it("rejects finderAction from free Coach (409 — D7)", async () => {
        vi.mocked(storage.getChatConversation).mockResolvedValue(
          createMockChatConversation(),
        );
        vi.mocked(storage.getEffectiveTierForUser).mockResolvedValue("free");
        vi.mocked(storage.getSubscriptionStatus).mockResolvedValue({
          tier: "free",
          expiresAt: null,
        });
        const res = await send({
          content: "Generate",
          finderAction: { type: "generate", flowId: FLOW },
        });
        expect(res.status).toBe(409);
      });

      it("Coach Pro: a finder action goes through the route to the Coach finder", async () => {
        vi.mocked(storage.getChatConversation).mockResolvedValue(
          createMockChatConversation(),
        );
        vi.mocked(storage.getChatMessages).mockResolvedValue([
          createMockChatMessage({
            id: 2,
            role: "assistant",
            metadata: { blocks: [listBlock] },
          }),
        ]);
        vi.mocked(storage.getChatMessageByTurnKey).mockResolvedValue(undefined);
        vi.mocked(storage.getDailySummary).mockResolvedValue({
          totalCalories: 0,
          totalProtein: 0,
          totalCarbs: 0,
          totalFat: 0,
          itemCount: 0,
        });
        const res = await send({
          content: "Search Spoonacular",
          finderAction: { type: "search_online", flowId: FLOW },
        });
        expect(res.status).toBe(200);
        expect(storage.createFinderUserMessage).toHaveBeenCalledWith(
          1,
          "1",
          "Search Spoonacular",
          {
            action: { flowId: FLOW, type: "search_online" },
            coachDailyLimit: expect.any(Number),
          },
        );
        expect(res.text).toContain('data: {"status":"Finding ideas for you…"}');
        expect(res.text).toContain(
          '"blocks":[{"type":"recipe_results","source":"inspired"',
        );
        expect(generateCoachProResponse).not.toHaveBeenCalled();
      });

      it("rejects a malformed finderAction (400)", async () => {
        const res = await send({
          content: "Generate",
          finderAction: { type: "answers", flowId: FLOW },
        });
        expect(res.status).toBe(400);
      });
    });
  });

  describe("Error paths", () => {
    it("GET /api/chat/conversations returns 500 on storage error", async () => {
      vi.mocked(storage.getChatConversations).mockRejectedValue(
        new Error("DB error"),
      );

      const res = await request(app)
        .get("/api/chat/conversations")
        .set("Authorization", "Bearer token");

      expect(res.status).toBe(500);
    });

    it("POST /api/chat/conversations returns 500 on storage error", async () => {
      vi.mocked(storage.createChatConversation).mockRejectedValue(
        new Error("DB error"),
      );

      const res = await request(app)
        .post("/api/chat/conversations")
        .set("Authorization", "Bearer token")
        .send({ title: "Test" });

      expect(res.status).toBe(500);
    });

    it("POST /api/chat/conversations returns 400 for invalid title", async () => {
      const res = await request(app)
        .post("/api/chat/conversations")
        .set("Authorization", "Bearer token")
        .send({ title: "x".repeat(201) });

      expect(res.status).toBe(400);
    });

    it("GET /api/chat/conversations/:id/messages returns 500 on storage error", async () => {
      vi.mocked(storage.getChatConversation).mockRejectedValue(
        new Error("DB error"),
      );

      const res = await request(app)
        .get("/api/chat/conversations/1/messages")
        .set("Authorization", "Bearer token");

      expect(res.status).toBe(500);
    });

    it("POST /api/chat/conversations/:id/messages returns 400 for invalid ID", async () => {
      const res = await request(app)
        .post("/api/chat/conversations/abc/messages")
        .set("Authorization", "Bearer token")
        .send({ content: "Hello" });

      expect(res.status).toBe(400);
    });

    it("POST /api/chat/conversations/:id/messages returns 401 when user not found", async () => {
      vi.mocked(storage.getChatConversation).mockResolvedValue(
        createMockChatConversation(),
      );
      vi.mocked(storage.getSubscriptionStatus).mockResolvedValue({
        tier: "premium",
        expiresAt: null,
      });
      vi.mocked(storage.getEffectiveTierForUser).mockResolvedValue("premium");
      vi.mocked(storage.getUser).mockResolvedValue(undefined);

      const res = await request(app)
        .post("/api/chat/conversations/1/messages")
        .set("Authorization", "Bearer token")
        .send({ content: "Hello" });

      expect(res.status).toBe(401);
    });

    it("DELETE /api/chat/conversations/:id returns 500 on storage error", async () => {
      vi.mocked(storage.deleteChatConversation).mockRejectedValue(
        new Error("DB error"),
      );

      const res = await request(app)
        .delete("/api/chat/conversations/1")
        .set("Authorization", "Bearer token");

      expect(res.status).toBe(500);
    });
  });

  describe("DELETE /api/chat/conversations/:id", () => {
    it("deletes a conversation", async () => {
      vi.mocked(storage.deleteChatConversation).mockResolvedValue(true);

      const res = await request(app)
        .delete("/api/chat/conversations/1")
        .set("Authorization", "Bearer token");

      expect(res.status).toBe(204);
    });

    it("returns 404 when not found", async () => {
      vi.mocked(storage.deleteChatConversation).mockResolvedValue(false);

      const res = await request(app)
        .delete("/api/chat/conversations/999")
        .set("Authorization", "Bearer token");

      expect(res.status).toBe(404);
    });

    it("returns 400 for invalid ID", async () => {
      const res = await request(app)
        .delete("/api/chat/conversations/abc")
        .set("Authorization", "Bearer token");

      expect(res.status).toBe(400);
    });
  });

  describe("DELETE /api/chat/messages/:id", () => {
    it("deletes a message and returns 204", async () => {
      vi.mocked(storage.deleteChatMessage).mockResolvedValue(true);
      const res = await request(app)
        .delete("/api/chat/messages/5")
        .set("Authorization", "Bearer valid-token");
      expect(res.status).toBe(204);
      expect(storage.deleteChatMessage).toHaveBeenCalledWith(5, "1");
    });

    it("returns 404 when message not found or not owned", async () => {
      vi.mocked(storage.deleteChatMessage).mockResolvedValue(false);
      const res = await request(app)
        .delete("/api/chat/messages/999")
        .set("Authorization", "Bearer valid-token");
      expect(res.status).toBe(404);
    });

    it("returns 400 for invalid message id", async () => {
      const res = await request(app)
        .delete("/api/chat/messages/abc")
        .set("Authorization", "Bearer valid-token");
      expect(res.status).toBe(400);
    });

    it("returns 401 without auth", async () => {
      vi.mocked(requireAuth).mockImplementationOnce(
        async (_req, res, _next) => {
          sendError(res, 401, "Unauthorized");
        },
      );
      const res = await request(app).delete("/api/chat/messages/5");
      expect(res.status).toBe(401);
    });
  });

  describe("POST /api/chat/messages/:id/report", () => {
    it("saves the report and returns 204", async () => {
      vi.mocked(storage.reportChatMessage).mockResolvedValue(true);
      const res = await request(app)
        .post("/api/chat/messages/5/report")
        .set("Authorization", "Bearer valid-token")
        .send({ reason: "harmful" });
      expect(res.status).toBe(204);
      expect(storage.reportChatMessage).toHaveBeenCalledWith(5, "1", "harmful");
    });

    it("returns 404 when the reply is not found, not the person's, or not an AI reply", async () => {
      vi.mocked(storage.reportChatMessage).mockResolvedValue(false);
      const res = await request(app)
        .post("/api/chat/messages/999/report")
        .set("Authorization", "Bearer valid-token")
        .send({ reason: "other" });
      expect(res.status).toBe(404);
    });

    it.each([
      ["a reason off the list", { reason: "spam" }],
      ["no reason", {}],
      ["extra text", { reason: "other", comment: "my condition is…" }],
    ])("returns 400 for %s and saves nothing", async (_name, body) => {
      const res = await request(app)
        .post("/api/chat/messages/5/report")
        .set("Authorization", "Bearer valid-token")
        .send(body);
      expect(res.status).toBe(400);
      expect(storage.reportChatMessage).not.toHaveBeenCalled();
    });

    it("returns 400 for an invalid message id", async () => {
      const res = await request(app)
        .post("/api/chat/messages/abc/report")
        .set("Authorization", "Bearer valid-token")
        .send({ reason: "other" });
      expect(res.status).toBe(400);
    });

    it("returns 401 without auth", async () => {
      vi.mocked(requireAuth).mockImplementationOnce(
        async (_req, res, _next) => {
          sendError(res, 401, "Unauthorized");
        },
      );
      const res = await request(app)
        .post("/api/chat/messages/5/report")
        .send({ reason: "other" });
      expect(res.status).toBe(401);
    });
  });

  describe("PUT /api/chat/messages/:id/feedback (Coach v2 step 1)", () => {
    const at = "2026-12-18T22:00:00.000Z";

    it("saves a thumbs up and returns the saved rating", async () => {
      vi.mocked(storage.setChatMessageFeedback).mockResolvedValue({
        rating: "up",
        at,
      });
      const res = await request(app)
        .put("/api/chat/messages/5/feedback")
        .set("Authorization", "Bearer valid-token")
        .send({ rating: "up" });
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ feedback: { rating: "up", at } });
      expect(storage.setChatMessageFeedback).toHaveBeenCalledWith(5, "1", {
        rating: "up",
      });
    });

    it("saves a thumbs down with a reason, and without one", async () => {
      vi.mocked(storage.setChatMessageFeedback).mockResolvedValue({
        rating: "down",
        reason: "ignored_my_profile",
        at,
      });
      for (const body of [
        { rating: "down", reason: "ignored_my_profile" },
        { rating: "down" },
      ]) {
        const res = await request(app)
          .put("/api/chat/messages/5/feedback")
          .set("Authorization", "Bearer valid-token")
          .send(body);
        expect(res.status).toBe(200);
        expect(storage.setChatMessageFeedback).toHaveBeenLastCalledWith(
          5,
          "1",
          body,
        );
      }
    });

    it("returns 404 when the reply is not found, not the person's, or not an AI reply", async () => {
      vi.mocked(storage.setChatMessageFeedback).mockResolvedValue(null);
      const res = await request(app)
        .put("/api/chat/messages/999/feedback")
        .set("Authorization", "Bearer valid-token")
        .send({ rating: "up" });
      expect(res.status).toBe(404);
    });

    it.each([
      ["a rating off the list", { rating: "meh" }],
      ["no rating", {}],
      ["a reason off the list", { rating: "down", reason: "spam" }],
      ["a reason on a thumbs up", { rating: "up", reason: "other" }],
      ["free text", { rating: "down", reason: "other", comment: "my meds…" }],
      ["a client-set time", { rating: "up", at }],
    ])("returns 400 for %s and saves nothing", async (_name, body) => {
      const res = await request(app)
        .put("/api/chat/messages/5/feedback")
        .set("Authorization", "Bearer valid-token")
        .send(body);
      expect(res.status).toBe(400);
      expect(storage.setChatMessageFeedback).not.toHaveBeenCalled();
    });

    it("returns 400 for an invalid message id", async () => {
      const res = await request(app)
        .put("/api/chat/messages/abc/feedback")
        .set("Authorization", "Bearer valid-token")
        .send({ rating: "up" });
      expect(res.status).toBe(400);
    });

    it("returns 401 without auth", async () => {
      vi.mocked(requireAuth).mockImplementationOnce(
        async (_req, res, _next) => {
          sendError(res, 401, "Unauthorized");
        },
      );
      const res = await request(app)
        .put("/api/chat/messages/5/feedback")
        .send({ rating: "up" });
      expect(res.status).toBe(401);
    });
  });

  describe("DELETE /api/chat/messages/:id/feedback (Coach v2 step 1)", () => {
    it("removes the rating and returns 204", async () => {
      vi.mocked(storage.clearChatMessageFeedback).mockResolvedValue(true);
      const res = await request(app)
        .delete("/api/chat/messages/5/feedback")
        .set("Authorization", "Bearer valid-token");
      expect(res.status).toBe(204);
      expect(storage.clearChatMessageFeedback).toHaveBeenCalledWith(5, "1");
    });

    it("returns 404 when the reply is not the person's AI reply", async () => {
      vi.mocked(storage.clearChatMessageFeedback).mockResolvedValue(false);
      const res = await request(app)
        .delete("/api/chat/messages/999/feedback")
        .set("Authorization", "Bearer valid-token");
      expect(res.status).toBe(404);
    });

    it("returns 400 for an invalid message id", async () => {
      const res = await request(app)
        .delete("/api/chat/messages/abc/feedback")
        .set("Authorization", "Bearer valid-token");
      expect(res.status).toBe(400);
      expect(storage.clearChatMessageFeedback).not.toHaveBeenCalled();
    });

    it("returns 401 without auth", async () => {
      vi.mocked(requireAuth).mockImplementationOnce(
        async (_req, res, _next) => {
          sendError(res, 401, "Unauthorized");
        },
      );
      const res = await request(app).delete("/api/chat/messages/5/feedback");
      expect(res.status).toBe(401);
    });
  });

  describe("PATCH /api/chat/conversations/:id/pin", () => {
    it("pins a conversation and returns the updated row", async () => {
      const updated = createMockChatConversation({
        id: 1,
        isPinned: true,
        pinnedAt: new Date(),
      });
      vi.mocked(storage.pinChatConversation).mockResolvedValue(updated);
      const res = await request(app)
        .patch("/api/chat/conversations/1/pin")
        .send({ isPinned: true })
        .set("Authorization", "Bearer valid-token");
      expect(res.status).toBe(200);
      expect(res.body.isPinned).toBe(true);
    });

    it("returns 404 when conversation not owned", async () => {
      vi.mocked(storage.pinChatConversation).mockResolvedValue(undefined);
      const res = await request(app)
        .patch("/api/chat/conversations/999/pin")
        .send({ isPinned: true })
        .set("Authorization", "Bearer valid-token");
      expect(res.status).toBe(404);
    });

    it("returns 400 for invalid body", async () => {
      const res = await request(app)
        .patch("/api/chat/conversations/1/pin")
        .send({ isPinned: "yes" })
        .set("Authorization", "Bearer valid-token");
      expect(res.status).toBe(400);
    });
  });

  describe("GET /api/chat/conversations with pagination + search", () => {
    it("passes search and page params to storage", async () => {
      vi.mocked(storage.getChatConversations).mockResolvedValue([]);
      await request(app)
        .get("/api/chat/conversations?type=coach&search=breakfast&page=2")
        .set("Authorization", "Bearer valid-token");
      expect(storage.getChatConversations).toHaveBeenCalledWith(
        "1",
        expect.any(Number),
        "coach",
        expect.objectContaining({ search: "breakfast", page: 2 }),
      );
    });

    it("lists the side chats, a remix with its source recipe", async () => {
      vi.mocked(storage.getChatConversations).mockResolvedValue([
        createMockChatConversation({
          type: "remix",
          metadata: { sourceRecipeId: 42, sourceRecipeTitle: "Pasta" },
        }),
      ]);
      const res = await request(app)
        .get("/api/chat/conversations?type=side")
        .set("Authorization", "Bearer valid-token");
      expect(res.status).toBe(200);
      expect(storage.getChatConversations).toHaveBeenLastCalledWith(
        "1",
        expect.any(Number),
        "side",
        expect.anything(),
      );
      expectResponseToMatch(
        res.body[0].metadata,
        remixConversationMetadataSchema,
      );
    });

    // Audit 2026-11-24 L42: a mistyped type silently listed every kind, and
    // the search text had no length limit.
    it("answers 400 for an unknown conversation type", async () => {
      vi.mocked(storage.getChatConversations).mockClear();
      const res = await request(app)
        .get("/api/chat/conversations?type=coahc")
        .set("Authorization", "Bearer valid-token");
      expect(res.status).toBe(400);
      expect(res.body.code).toBe("VALIDATION_ERROR");
      expect(storage.getChatConversations).not.toHaveBeenCalled();
    });

    it("cuts an over-long search to 200 characters", async () => {
      vi.mocked(storage.getChatConversations).mockResolvedValue([]);
      const res = await request(app)
        .get(`/api/chat/conversations?search=${"a".repeat(5000)}`)
        .set("Authorization", "Bearer valid-token");
      expect(res.status).toBe(200);
      expect(storage.getChatConversations).toHaveBeenCalledWith(
        "1",
        expect.any(Number),
        undefined,
        expect.objectContaining({ search: "a".repeat(200) }),
      );
    });

    it("answers 400 for a repeated search parameter", async () => {
      vi.mocked(storage.getChatConversations).mockClear();
      const res = await request(app)
        .get("/api/chat/conversations?search=a&search=b")
        .set("Authorization", "Bearer valid-token");
      expect(res.status).toBe(400);
      expect(storage.getChatConversations).not.toHaveBeenCalled();
    });

    it("still lists every kind when no type is given", async () => {
      vi.mocked(storage.getChatConversations).mockResolvedValue([]);
      const res = await request(app)
        .get("/api/chat/conversations")
        .set("Authorization", "Bearer valid-token");
      expect(res.status).toBe(200);
      expect(storage.getChatConversations).toHaveBeenCalledWith(
        "1",
        expect.any(Number),
        undefined,
        expect.objectContaining({ search: undefined }),
      );
    });
  });
});
