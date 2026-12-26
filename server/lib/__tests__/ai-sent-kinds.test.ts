import { describe, it, expect, vi, beforeEach } from "vitest";
import type { AiSentKind } from "@shared/lib/ai-sends";
import type { User, UserProfile } from "@shared/schema";
import { aiChat } from "../ai-client";
import { storage } from "../../storage";
import {
  createMockChatMessage,
  createMockCoachNotebookEntry,
  createMockPantryItem,
  createMockUser,
  createMockUserProfile,
} from "../../__tests__/factories";
import { AI_SEND_SOURCES } from "../ai-send-log";
import { generateRecipeChatResponse } from "../../services/recipe-chat";
import { getSubstitutions } from "../../services/ingredient-substitution";
import { extractNotebookEntries } from "../../services/notebook-extraction";
import {
  extractOfferDetails,
  extractQuery,
} from "../../services/recipe-finder/extract-query";
import { askClarifying } from "../../services/recipe-finder/ask-clarifying";
import { askDishFollowUps } from "../../services/recipe-finder/ask-follow-ups";
import { generateRecipeContent } from "../../services/recipe-generation";
import { generateMealSuggestions } from "../../services/meal-suggestions";
import { generateMealPlanFromPantry } from "../../services/pantry-meal-plan";
import {
  generateInstructions,
  generateSuggestions,
} from "../../services/suggestion-generation";
import { suggestListing } from "../../services/inspired-recipes/suggest-listing";
import { analyzeMenuPhoto } from "../../services/menu-analysis";

// Every request here fails: only what each one says it holds matters.
vi.mock("../ai-client", () => ({
  aiChat: vi.fn(() => Promise.reject(new Error("no AI in this test"))),
}));
vi.mock("../../storage", () => ({
  storage: {
    getUser: vi.fn(),
    getUserProfile: vi.fn(),
    getNotebookEntryCount: vi.fn().mockResolvedValue(3),
    getActiveNotebookEntries: vi.fn().mockResolvedValue([]),
  },
}));

const EMPTY = createMockUserProfile({
  allergies: [],
  dietType: null,
  foodDislikes: [],
  primaryGoal: null,
  householdSize: null,
  cuisinePreferences: [],
  cookingSkillLevel: null,
  cookingTimeAvailable: null,
});
const FULL = createMockUserProfile({
  allergies: [{ name: "peanuts", severity: "severe" }],
  dietType: "vegan",
  foodDislikes: ["olives"],
  primaryGoal: "lose_weight",
  householdSize: 2,
  cuisinePreferences: ["thai"],
  cookingSkillLevel: "beginner",
  cookingTimeAvailable: "quick",
});
const TARGETS = { calories: 2000, protein: 100, carbs: 200, fat: 60 };

/** The kinds the one AI request of `run` says it holds, sorted. */
async function sentBy(run: () => Promise<unknown>): Promise<AiSentKind[]> {
  await run().catch(() => undefined);
  expect(aiChat).toHaveBeenCalledTimes(1);
  const [source, , options] = vi.mocked(aiChat).mock.calls[0];
  const sent = options?.logged?.sent;
  if (!sent) throw new Error(`${source} did not say what it holds`);
  // The table is every kind a feature can send, so no caller goes beyond it.
  for (const kind of sent) expect(AI_SEND_SOURCES[source].sent).toContain(kind);
  return [...sent].sort();
}

async function drain(stream: AsyncIterable<unknown>) {
  const it = stream[Symbol.asyncIterator]();
  while (!(await it.next()).done);
}

beforeEach(() => {
  vi.mocked(aiChat).mockClear();
  vi.mocked(storage.getActiveNotebookEntries).mockResolvedValue([]);
});

const swap = (profile: UserProfile, photoId = "") =>
  getSubstitutions(
    [
      {
        id: "1",
        name: "exotic dragon fruit",
        quantity: 1,
        unit: "",
        confidence: 1,
        category: "other",
        photoId,
        userEdited: false,
      },
    ],
    profile,
  );
const menu = (profile: UserProfile, user: Partial<User> = {}) => {
  vi.mocked(storage.getUser).mockResolvedValue(createMockUser(user));
  vi.mocked(storage.getUserProfile).mockResolvedValue(profile);
  return analyzeMenuPhoto("abc", "1");
};

const WHOLE_PROFILE: AiSentKind[] = ["allergies", "cooking_habits", "diet"];

describe("what a request with the profile in it holds", () => {
  const features: [
    string,
    (profile: UserProfile) => Promise<unknown>,
    AiSentKind[],
    AiSentKind[],
  ][] = [
    [
      "recipe chat",
      (p) =>
        drain(generateRecipeChatResponse([{ role: "user", content: "x" }], p)),
      ["message"],
      WHOLE_PROFILE,
    ],
    ["a swap", (p) => swap(p), ["recipe"], ["allergies", "diet", "goals"]],
    [
      "a recipe idea",
      (p) => generateRecipeContent({ productName: "soup", userProfile: p }),
      ["photo_result", "request"],
      WHOLE_PROFILE,
    ],
    [
      "meal ideas",
      (p) =>
        generateMealSuggestions({
          userId: "1",
          date: "2026-12-25",
          mealType: "dinner",
          userProfile: p,
          dailyTargets: TARGETS,
          existingMeals: [],
          remainingBudget: TARGETS,
        }),
      ["food_today", "goals", "planned_meals", "recipe_titles"],
      WHOLE_PROFILE,
    ],
    [
      "a pantry plan",
      (p) =>
        generateMealPlanFromPantry({
          pantryItems: [createMockPantryItem()],
          userProfile: p,
          dailyTargets: TARGETS,
          days: 1,
          householdSize: 1,
        }),
      // The prompt always says how many they cook for.
      ["cooking_habits", "goals", "pantry"],
      ["allergies", "diet"],
    ],
    [
      "suggestions",
      (p) => generateSuggestions({ productName: "milk", userProfile: p }),
      ["food_item"],
      WHOLE_PROFILE,
    ],
    [
      "instructions",
      (p) =>
        generateInstructions({
          productName: "milk",
          suggestionTitle: "x",
          suggestionType: "recipe",
          userProfile: p,
        }),
      ["food_item"],
      WHOLE_PROFILE,
    ],
    [
      "inspired suggestions",
      (p) =>
        suggestListing({
          request: "x",
          inspirationTitles: ["Stew"],
          profile: p,
          count: 1,
        }),
      ["recipe_titles", "request"],
      [...WHOLE_PROFILE, "goals"],
    ],
    [
      "a menu",
      (p) => menu(p, { dailyCalorieGoal: null, dailyProteinGoal: null }),
      ["photo"],
      ["allergies", "diet", "goals"],
    ],
  ];

  it.each(features)("%s: nothing of an empty profile", async (_, run, base) => {
    expect(await sentBy(() => run(EMPTY))).toEqual(base);
  });

  it.each(features)("%s: a full profile", async (_, run, base, extra) => {
    expect(await sentBy(() => run(FULL))).toEqual([...base, ...extra].sort());
  });

  it("names a photo result only for ingredients read from a photo", async () => {
    expect(await sentBy(() => swap(EMPTY, "photo-1"))).toEqual([
      "photo_result",
    ]);
  });

  it("names a menu scan's goals when only the daily goal is set", async () => {
    expect(
      await sentBy(() =>
        menu(EMPTY, { dailyCalorieGoal: 1800, dailyProteinGoal: null }),
      ),
    ).toEqual(["goals", "photo"]);
  });
});

describe("what a chat's helper requests hold", () => {
  const said = [{ role: "user" as const, content: "curry" }];
  const earlier = [
    { role: "user" as const, content: "hi" },
    { role: "assistant" as const, content: "hello" },
  ];
  const rows = earlier.map((m) => createMockChatMessage(m));
  const details = { ingredients: [], fromConversation: false };
  const notes = (messages: { role: "user" | "assistant"; content: string }[]) =>
    extractNotebookEntries(messages, "1", 1, { tz: "UTC" });
  const reply = { role: "assistant" as const, content: "Try lentils" };

  it.each<[string, () => Promise<unknown>, AiSentKind[]]>([
    ["notes, first message", () => notes([...said, reply]), ["message"]],
    [
      "notes, later message",
      () => notes([...earlier, ...said, reply]),
      ["earlier_messages", "message"],
    ],
    [
      "notes, first message after the Coach spoke first",
      () => notes([reply, ...said, reply]),
      ["earlier_messages", "message"],
    ],
    ["search, no diet", () => extractQuery("curry"), ["message"]],
    [
      "search, with a diet",
      () => extractQuery("curry", { dietType: "vegan" }),
      ["diet", "message"],
    ],
    [
      "search, grown from an earlier message",
      () => extractQuery("curry. no nuts", { holdsEarlier: true }),
      ["earlier_messages", "message"],
    ],
    ["offer, first", () => extractOfferDetails("curry", []), ["message"]],
    [
      "offer, later",
      () => extractOfferDetails("curry", rows),
      ["earlier_messages", "message"],
    ],
    ["questions, first", () => askClarifying("curry", []), ["message"]],
    [
      "questions, later",
      () => askClarifying("curry", earlier),
      ["earlier_messages", "message"],
    ],
    [
      "follow-ups, first",
      () => askDishFollowUps("curry", details, []),
      ["message"],
    ],
    [
      "follow-ups, later",
      () => askDishFollowUps("curry", details, earlier),
      ["earlier_messages", "message"],
    ],
    [
      "recipe chat, later, from a screen",
      () =>
        drain(
          generateRecipeChatResponse([...earlier, ...said], EMPTY, "a screen"),
        ),
      ["earlier_messages", "message", "screen"],
    ],
    [
      "recipe chat, holding more than the messages show",
      () =>
        drain(
          generateRecipeChatResponse(said, EMPTY, undefined, {
            alsoHolds: ["earlier_messages", "photo_result"],
          }),
        ),
      ["earlier_messages", "message", "photo_result"],
    ],
    [
      "recipe chat, a remix",
      () =>
        drain(
          generateRecipeChatResponse(said, FULL, "a screen", {
            systemPromptOverride: "remix prompt",
          }),
        ),
      [...WHOLE_PROFILE, "message", "recipe"].sort() as AiSentKind[],
    ],
  ])("%s", async (_, run, kinds) => {
    expect(await sentBy(run)).toEqual(kinds);
  });

  it("names the Coach's notes when there are some", async () => {
    vi.mocked(storage.getActiveNotebookEntries).mockResolvedValue([
      createMockCoachNotebookEntry({ content: "Likes beans" }),
    ]);
    expect(await sentBy(() => notes([...said, reply]))).toEqual([
      "coach_notes",
      "message",
    ]);
  });
});
