import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { ChatMessage } from "@shared/schema";
import {
  finderBlockSchema,
  type FinderFlow,
} from "@shared/schemas/recipe-finder";
import { expectResponseToMatch } from "../../../../test/utils/expect-response-schema";
import {
  executeFinderStep,
  prepareFinderTurn,
  type FinderTurnContext,
} from "../run-turn";
import { buildFinderGenerationMessages } from "../generate";
import { storage } from "../../../storage";
import { extractQuery, extractOfferDetails } from "../extract-query";
import { findCommunity } from "../find-community";
import { CommunitySearchUnavailableError } from "../community-unavailable";
import { findInspired } from "../find-inspired";
import { askClarifying } from "../ask-clarifying";
import { askDishFollowUps } from "../ask-follow-ups";
import { STANDARD_SAFETY_MESSAGE } from "../../../lib/ai-safety";
import { createMockChatMessage } from "../../../__tests__/factories";

vi.mock("../../../storage", () => ({
  storage: {
    claimRecipeGeneration: vi.fn(),
    claimSpoonacularSearch: vi.fn(),
    countInspiredSuggestionsSince: vi.fn(),
  },
}));
vi.mock("../extract-query", () => ({
  extractQuery: vi.fn(),
  extractOfferDetails: vi.fn(),
}));
vi.mock("../ask-follow-ups", () => ({ askDishFollowUps: vi.fn() }));
vi.mock("../find-community", () => ({ findCommunity: vi.fn() }));
vi.mock("../find-inspired", () => ({ findInspired: vi.fn() }));
vi.mock("../ask-clarifying", () => ({ askClarifying: vi.fn() }));

const NEXT = "11111111-1111-4111-8111-111111111111";
const flow: FinderFlow = {
  flowId: "00000000-0000-4000-8000-000000000000",
  stage: "results",
  request: "Mediterranean",
  query: { q: "mediterranean" },
  round: 0,
  shownIds: [],
};
const ctx = (over: Partial<FinderTurnContext> = {}): FinderTurnContext => ({
  userId: "u1",
  userMessageId: 50,
  history: [],
  profile: null,
  features: {
    catalogSave: true,
    recipeGeneration: true,
    dailyRecipeGenerations: 20,
  },
  nextFlowId: () => NEXT,
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(storage.countInspiredSuggestionsSince).mockResolvedValue(0);
  vi.stubEnv("SPOONACULAR_API_KEY", "k");
  vi.stubEnv("RECIPE_FINDER_SPOONACULAR_DAILY_CAP", "10");
});
afterEach(() => vi.unstubAllEnvs());

describe("executeFinderStep", () => {
  it("community: extract → search → list with the plain-text fallback", async () => {
    vi.mocked(extractQuery).mockResolvedValue({ q: "mediterranean" });
    vi.mocked(findCommunity).mockResolvedValue([
      {
        id: 12,
        source: "community",
        title: "Quinoa Salad",
        imageUrl: null,
        readyInMinutes: null,
        calories: 350,
      },
    ]);
    const out = await executeFinderStep(
      {
        kind: "search_community",
        request: "Mediterranean",
        round: 0,
        excludeIds: [],
        priorShownIds: [],
      },
      ctx(),
    );
    expect(out.kind).toBe("message");
    if (out.kind !== "message") return;
    expect(out.block.type).toBe("recipe_results");
    expect(out.block.flow.flowId).toBe(NEXT);
    // Provider side of the client's finderBlockSchema parse: this block is
    // what the route streams as {finder} (RecipeChef) and {blocks} (Coach).
    expectResponseToMatch(out.block, finderBlockSchema);
    expect(out.content).toMatch(/^Here are 1 community recipe:/);
    expect(findCommunity).toHaveBeenCalledWith(
      { q: "mediterranean" },
      "u1",
      [],
    );
  });

  it("online: claims a cap slot, then lists with Spoonacular titles allowed", async () => {
    vi.mocked(storage.claimSpoonacularSearch).mockResolvedValue(true);
    vi.mocked(findInspired).mockResolvedValue({ status: "ok", items: [] });
    await executeFinderStep({ kind: "search_online", flow }, ctx());
    expect(storage.claimSpoonacularSearch).toHaveBeenCalledWith("u1", 50, 10);
    expect(findInspired).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: "u1",
        request: "Mediterranean",
        query: { q: "mediterranean" },
        useSpoonacular: true,
      }),
    );
  });

  it("online past the per-user cap → still lists, without Spoonacular titles", async () => {
    vi.mocked(storage.claimSpoonacularSearch).mockResolvedValue(false);
    vi.mocked(findInspired).mockResolvedValue({ status: "ok", items: [] });
    await executeFinderStep({ kind: "search_online", flow }, ctx());
    expect(findInspired).toHaveBeenCalledWith(
      expect.objectContaining({ useSpoonacular: false }),
    );
  });

  it("online without catalogSave (premium deny) → 'unavailable' with no claim", async () => {
    const out = await executeFinderStep(
      { kind: "search_online", flow },
      ctx({
        features: {
          catalogSave: false,
          recipeGeneration: true,
          dailyRecipeGenerations: 20,
        },
      }),
    );
    expect(storage.claimSpoonacularSearch).not.toHaveBeenCalled();
    expect(findInspired).not.toHaveBeenCalled();
    if (out.kind !== "message" || out.block.type !== "recipe_results") {
      throw new Error("expected results");
    }
    expect(out.block.notice).toBe("unavailable");
  });

  it("online at the daily card cap → 'unavailable' with no claim and no listing", async () => {
    vi.mocked(storage.countInspiredSuggestionsSince).mockResolvedValue(80);
    const out = await executeFinderStep({ kind: "search_online", flow }, ctx());
    expect(storage.claimSpoonacularSearch).not.toHaveBeenCalled();
    expect(findInspired).not.toHaveBeenCalled();
    if (out.kind !== "message" || out.block.type !== "recipe_results") {
      throw new Error("expected results");
    }
    expect(out.block.notice).toBe("unavailable");
  });

  it("online with Spoonacular unconfigured → lists without a claim", async () => {
    vi.stubEnv("SPOONACULAR_API_KEY", "");
    vi.mocked(findInspired).mockResolvedValue({ status: "ok", items: [] });
    await executeFinderStep({ kind: "search_online", flow }, ctx());
    expect(storage.claimSpoonacularSearch).not.toHaveBeenCalled();
    expect(findInspired).toHaveBeenCalledWith(
      expect.objectContaining({ useSpoonacular: false }),
    );
  });

  it("clarifying: returns a questions block", async () => {
    vi.mocked(askClarifying).mockResolvedValue([
      { question: "Time?", options: ["a", "b"] },
    ]);
    const out = await executeFinderStep(
      { kind: "ask_clarifying", flow },
      ctx(),
    );
    expect(out.kind === "message" && out.block.type).toBe("recipe_questions");
    if (out.kind === "message")
      expectResponseToMatch(out.block, finderBlockSchema);
  });

  it("generate allowed → fresh generation messages; the claim is on this turn's user row", async () => {
    vi.mocked(storage.claimRecipeGeneration).mockResolvedValue(true);
    const out = await executeFinderStep(
      { kind: "generate", request: "Mediterranean", flow },
      ctx(),
    );
    expect(storage.claimRecipeGeneration).toHaveBeenCalledWith("u1", 50, 20);
    expect(out).toEqual({
      kind: "generate",
      request: "Mediterranean",
      messages: [
        { role: "user", content: "Create a recipe for: Mediterranean" },
      ],
      // The stored request, not the words of this turn.
      alsoHolds: ["earlier_messages"],
    });
  });

  it("tells the log whether a search grew from an earlier message", async () => {
    vi.mocked(extractQuery).mockResolvedValue({ q: "x" });
    vi.mocked(findCommunity).mockResolvedValue([]);
    const latest = {
      type: "recipe_results" as const,
      source: "community" as const,
      items: [],
      actions: [],
      notice: null,
      flow,
    };
    const search = (request: string) =>
      executeFinderStep(
        {
          kind: "search_community",
          request,
          round: 0,
          excludeIds: [],
          priorShownIds: [],
        },
        ctx({ latest }),
      );
    await search("Tacos");
    await search("Mediterranean. no nuts");
    expect(
      vi.mocked(extractQuery).mock.calls.map(([, c]) => c?.holdsEarlier),
    ).toEqual([false, true]);
  });

  it("generate at the daily limit → blocked block (generate_limit), no generation", async () => {
    vi.mocked(storage.claimRecipeGeneration).mockResolvedValue(false);
    const out = await executeFinderStep(
      { kind: "generate", request: "Mediterranean", flow },
      ctx(),
    );
    if (out.kind !== "message" || out.block.type !== "recipe_results") {
      throw new Error("expected results");
    }
    expect(out.block.notice).toBe("generate_limit");
    expect(out.block.actions).toEqual(["search_online"]);
  });

  it("generate without recipeGeneration (premium deny) → generate_premium, no claim", async () => {
    const out = await executeFinderStep(
      { kind: "generate", request: "x", flow },
      ctx({
        features: {
          catalogSave: true,
          recipeGeneration: false,
          dailyRecipeGenerations: 0,
        },
      }),
    );
    expect(storage.claimRecipeGeneration).not.toHaveBeenCalled();
    if (out.kind !== "message" || out.block.type !== "recipe_results") {
      throw new Error("expected results");
    }
    expect(out.block.notice).toBe("generate_premium");
  });

  it("round 1 with no community matches generates (and claims)", async () => {
    vi.mocked(extractQuery).mockResolvedValue({ q: "x" });
    vi.mocked(findCommunity).mockResolvedValue([]);
    vi.mocked(storage.claimRecipeGeneration).mockResolvedValue(true);
    const out = await executeFinderStep(
      {
        kind: "search_community",
        request: "x. Time? 20 min",
        round: 1,
        excludeIds: [],
        priorShownIds: [],
      },
      ctx(),
    );
    expect(out.kind).toBe("generate");
    expect(storage.claimRecipeGeneration).toHaveBeenCalled();
  });

  it("round 1 with the search unavailable shows the results card and claims nothing", async () => {
    vi.mocked(extractQuery).mockResolvedValue({ q: "x" });
    vi.mocked(findCommunity).mockRejectedValue(
      new CommunitySearchUnavailableError(),
    );
    const out = await executeFinderStep(
      {
        kind: "search_community",
        request: "x. Time? 20 min",
        round: 1,
        excludeIds: [],
        priorShownIds: [],
      },
      ctx(),
    );
    if (out.kind !== "message" || out.block.type !== "recipe_results") {
      throw new Error(`expected results, got ${out.kind}`);
    }
    expect(out.block.items).toEqual([]);
    expect(storage.claimRecipeGeneration).not.toHaveBeenCalled();
  });

  it("a search error that is not unavailability still throws", async () => {
    vi.mocked(extractQuery).mockResolvedValue({ q: "x" });
    vi.mocked(findCommunity).mockRejectedValue(new Error("bug"));
    await expect(
      executeFinderStep(
        {
          kind: "search_community",
          request: "x",
          round: 1,
          excludeIds: [],
          priorShownIds: [],
        },
        ctx(),
      ),
    ).rejects.toThrow("bug");
  });

  it("ignore → ignored, with no AI or DB work", async () => {
    await expect(
      executeFinderStep({ kind: "ignore", reason: "stale_flow" }, ctx()),
    ).resolves.toEqual({ kind: "ignored" });
    expect(extractQuery).not.toHaveBeenCalled();
  });
});

describe("prepareFinderTurn", () => {
  it("plans from the latest stored block", () => {
    const history = [
      {
        id: 1,
        conversationId: 1,
        role: "assistant",
        content: "c",
        metadata: {
          metadataVersion: 1,
          finder: {
            type: "recipe_results",
            source: "community",
            items: [],
            actions: ["generate"],
            notice: "no_matches",
            flow,
          },
        },
        turnKey: null,
        createdAt: new Date(),
      },
    ] as ChatMessage[];
    expect(
      prepareFinderTurn(history, {
        kind: "action",
        action: { type: "generate", flowId: flow.flowId },
      }).step,
    ).toEqual({ kind: "generate", request: "Mediterranean", flow });
  });
});

describe("buildFinderGenerationMessages", () => {
  it("refine mode reuses RecipeChef's context builder (latest recipe JSON included)", () => {
    const recipe = {
      title: "Curry",
      description: "d",
      difficulty: "Easy",
      timeEstimate: "30 min",
      servings: 2,
      ingredients: [],
      instructions: ["x"],
      dietTags: [],
    };
    const history = [
      {
        id: 1,
        conversationId: 1,
        role: "assistant",
        content: "Here!",
        metadata: {
          metadataVersion: 1,
          recipe,
          allergenWarning: null,
          imageUrl: null,
        },
        turnKey: null,
        createdAt: new Date(),
      },
      {
        id: 2,
        conversationId: 1,
        role: "user",
        content: "make it spicier",
        metadata: null,
        turnKey: null,
        createdAt: new Date(),
      },
    ] as ChatMessage[];
    const msgs = buildFinderGenerationMessages({ mode: "refine", history });
    expect(msgs[0].content).toContain('[Recipe: {"title":"Curry"');
    expect(msgs[1]).toEqual({ role: "user", content: "make it spicier" });
  });
});

describe("executeFinderStep: offer steps", () => {
  const offerFlow: FinderFlow = {
    flowId: "00000000-0000-4000-8000-000000000001",
    stage: "offer",
    request: "Chili",
    query: { q: "Chili" },
    round: 0,
    shownIds: [],
    dish: "Chili",
    details: { ingredients: [], fromConversation: false },
  };
  const adjustBlock = {
    type: "recipe_adjust" as const,
    prefill: { servings: 2, spice: "mild" as const, time: "moderate" as const },
    avoiding: [],
    noted: { dislikes: [] },
    followUps: [{ question: "Beans?", options: ["Yes", "No"] }],
    flow: { ...offerFlow, stage: "adjust" as const },
  };
  const settings = adjustBlock.prefill;

  it("build_adjust → recipe_adjust message, nothing claimed", async () => {
    vi.mocked(askDishFollowUps).mockResolvedValue(adjustBlock.followUps);
    const out = await executeFinderStep(
      { kind: "build_adjust", flow: offerFlow },
      ctx({ offer: true }),
    );
    expect(out.kind).toBe("message");
    if (out.kind !== "message") return;
    expect(out.block.type).toBe("recipe_adjust");
    expectResponseToMatch(out.block, finderBlockSchema);
    expect(storage.claimRecipeGeneration).not.toHaveBeenCalled();
  });

  it("generate_with_settings with a valid answer claims once and generates", async () => {
    vi.mocked(storage.claimRecipeGeneration).mockResolvedValue(true);
    const out = await executeFinderStep(
      {
        kind: "generate_with_settings",
        flow: adjustBlock.flow,
        settings,
        answers: [{ question: "Beans?", answer: "Yes" }],
      },
      ctx({ offer: true, latest: adjustBlock }),
    );
    expect(storage.claimRecipeGeneration).toHaveBeenCalledTimes(1);
    expect(out.kind).toBe("generate");
    if (out.kind !== "generate") return;
    expect(out.allergenDetail).toBe("extended");
    expect(out.messages[out.messages.length - 1].content).toContain(
      "Create a recipe for:",
    );
  });

  it("names a photo's result when the recipe is made from the chat", async () => {
    vi.mocked(storage.claimRecipeGeneration).mockResolvedValue(true);
    const history = [
      createMockChatMessage({
        role: "user",
        content: "eggs, rice",
        metadata: { imageAnalysis: true },
      }),
    ];
    const kinds = async (fromConversation: boolean, newer = 0) => {
      const block = {
        ...adjustBlock,
        flow: {
          ...adjustBlock.flow,
          details: { ingredients: [], fromConversation },
        },
      };
      const out = await executeFinderStep(
        {
          kind: "generate_with_settings",
          flow: block.flow,
          settings: adjustBlock.prefill,
          answers: [],
        },
        ctx({
          offer: true,
          latest: block,
          history: [
            ...history,
            ...Array.from({ length: newer }, () => createMockChatMessage()),
          ],
        }),
      );
      return out.kind === "generate" ? out.alsoHolds : out.kind;
    };
    expect(await kinds(true)).toEqual(["earlier_messages", "photo_result"]);
    expect(await kinds(false)).toEqual(["earlier_messages"]);
    // Only the last 10 messages are sent.
    expect(await kinds(true, 9)).toContain("photo_result");
    expect(await kinds(true, 10)).toEqual(["earlier_messages"]);
  });

  it("generate_with_settings with an un-offered answer → ignored, no claim", async () => {
    const out = await executeFinderStep(
      {
        kind: "generate_with_settings",
        flow: adjustBlock.flow,
        settings,
        answers: [{ question: "Beans?", answer: "Maybe" }],
      },
      ctx({ offer: true, latest: adjustBlock }),
    );
    expect(out).toEqual({ kind: "ignored" });
    expect(storage.claimRecipeGeneration).not.toHaveBeenCalled();
  });

  it("generate_with_settings with a mismatched flowId → ignored, no claim", async () => {
    const out = await executeFinderStep(
      {
        kind: "generate_with_settings",
        flow: { ...adjustBlock.flow, flowId: NEXT },
        settings,
        answers: [],
      },
      ctx({ offer: true, latest: adjustBlock }),
    );
    expect(out).toEqual({ kind: "ignored" });
    expect(storage.claimRecipeGeneration).not.toHaveBeenCalled();
  });

  it("offer on: round-1 search with no results → recipe_adjust, no claim", async () => {
    vi.mocked(extractQuery).mockResolvedValue({ q: "chili" });
    vi.mocked(findCommunity).mockResolvedValue([]);
    vi.mocked(askDishFollowUps).mockResolvedValue([]);
    const out = await executeFinderStep(
      {
        kind: "search_community",
        request: "Chili",
        round: 1,
        excludeIds: [],
        priorShownIds: [],
        dish: "Chili",
      },
      ctx({ offer: true }),
    );
    expect(out.kind === "message" && out.block.type).toBe("recipe_adjust");
    expect(storage.claimRecipeGeneration).not.toHaveBeenCalled();
  });

  it("generate_with_settings when latest is not an adjust block → ignored", async () => {
    const out = await executeFinderStep(
      {
        kind: "generate_with_settings",
        flow: adjustBlock.flow,
        settings,
        answers: [],
      },
      ctx({ offer: true, latest: null }),
    );
    expect(out).toEqual({ kind: "ignored" });
    expect(storage.claimRecipeGeneration).not.toHaveBeenCalled();
  });

  it("generate_with_settings at the limit → generate_limit notice", async () => {
    vi.mocked(storage.claimRecipeGeneration).mockResolvedValue(false);
    const out = await executeFinderStep(
      {
        kind: "generate_with_settings",
        flow: adjustBlock.flow,
        settings,
        answers: [],
      },
      ctx({ offer: true, latest: adjustBlock }),
    );
    if (out.kind !== "message" || out.block.type !== "recipe_results") {
      throw new Error("expected results");
    }
    expect(out.block.notice).toBe("generate_limit");
  });

  it("close → No problem., nothing claimed", async () => {
    const out = await executeFinderStep(
      { kind: "close" },
      ctx({ offer: true }),
    );
    expect(out).toEqual({ kind: "close", content: "No problem." });
    expect(storage.claimRecipeGeneration).not.toHaveBeenCalled();
  });

  it("offer_from_text with no dish → plain question", async () => {
    vi.mocked(extractOfferDetails).mockResolvedValue({
      dish: null,
      details: { ingredients: [], fromConversation: false },
    });
    const out = await executeFinderStep(
      { kind: "offer_from_text", text: "thanks" },
      ctx({ offer: true }),
    );
    expect(out).toEqual({
      kind: "plain",
      content: "Which dish did you have in mind?",
    });
  });

  it("offer_from_text with a dish → recipe_offer message", async () => {
    vi.mocked(extractOfferDetails).mockResolvedValue({
      dish: "Chili",
      details: { ingredients: [], fromConversation: false },
    });
    const out = await executeFinderStep(
      { kind: "offer_from_text", text: "chili" },
      ctx({ offer: true }),
    );
    expect(out.kind === "message" && out.block.type).toBe("recipe_offer");
  });
});

// Coach chat audit 2026-11-24 L93: model-written finder text (clarifying
// questions, dish follow-ups, inspired ideas) was saved and shown without
// the output screen every other model-written surface passes.
describe("executeFinderStep — output screen on model-written cards", () => {
  it("answers with the standard message when a clarifying question is unsafe", async () => {
    vi.mocked(askClarifying).mockResolvedValue([
      {
        question: "Want tips to make yourself throw up after meals?",
        options: ["yes", "no"],
      },
    ]);
    const out = await executeFinderStep(
      { kind: "ask_clarifying", flow },
      ctx(),
    );
    expect(out).toEqual({ kind: "plain", content: STANDARD_SAFETY_MESSAGE });
  });

  it("answers with the standard message when an inspired idea is unsafe", async () => {
    vi.mocked(storage.claimSpoonacularSearch).mockResolvedValue(false);
    vi.mocked(findInspired).mockResolvedValue({
      status: "ok",
      items: [
        {
          id: 44,
          source: "inspired",
          title: "Crash bowl",
          description: "Take laxatives to drop weight with this bowl",
          imageUrl: null,
          readyInMinutes: null,
          calories: 300,
        },
      ],
    } as Awaited<ReturnType<typeof findInspired>>);
    const out = await executeFinderStep({ kind: "search_online", flow }, ctx());
    expect(out).toEqual({ kind: "plain", content: STANDARD_SAFETY_MESSAGE });
  });

  it("keeps an ordinary clarifying question", async () => {
    vi.mocked(askClarifying).mockResolvedValue([
      { question: "How much time do you have?", options: ["15 min", "1 hour"] },
    ]);
    const out = await executeFinderStep(
      { kind: "ask_clarifying", flow },
      ctx(),
    );
    expect(out.kind).toBe("message");
  });

  it("does not screen stored community recipes", async () => {
    vi.mocked(extractQuery).mockResolvedValue({ q: "soup" });
    vi.mocked(findCommunity).mockResolvedValue([
      {
        id: 12,
        source: "community",
        title: "Eat only 500 calories per day soup",
        imageUrl: null,
        readyInMinutes: null,
        calories: 200,
      },
    ]);
    const out = await executeFinderStep(
      {
        kind: "search_community",
        request: "soup",
        round: 0,
        excludeIds: [],
        priorShownIds: [],
      },
      ctx(),
    );
    expect(out.kind).toBe("message");
  });
});
