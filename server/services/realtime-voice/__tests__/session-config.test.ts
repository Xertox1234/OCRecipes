import { describe, it, expect, vi } from "vitest";

import {
  buildVoiceInstructions,
  buildVoiceSession,
  CONFIRM_CARD_TOOL,
  toRealtimeTools,
  voiceToolOptions,
} from "../session-config";
import { REALTIME_VOICE_MODEL, VOICE_LINES } from "../config";
import { getToolDefinitions } from "../../coach-tools";
import type {
  CardCapability,
  OptionalCardKind,
} from "../../coach-pro-chat/card-capability";

vi.mock("../../../storage", () => ({ storage: {} }));
vi.mock("../../nutrition-lookup", () => ({ lookupNutrition: vi.fn() }));
vi.mock("../../recipe-finder/find-community", () => ({
  findCommunity: vi.fn(),
}));
vi.mock("../../ingredient-substitution", () => ({ getSubstitutions: vi.fn() }));
vi.mock("../../../lib/logger", () => ({
  logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

function cap(kinds: OptionalCardKind[], enabled = true): CardCapability {
  return {
    enabled,
    kinds: new Set(kinds),
    planShop: false,
    quickLog: false,
    dayProgress: false,
    weekProgress: false,
    weekPlan: false,
    groceryList: false,
    myRecipe: false,
    moreCharts: false,
    labelCompare: false,
    weeklyReport: false,
    layoutPanel: false,
    composedCard: false,
    scanButton: false,
  };
}

describe("toRealtimeTools", () => {
  it("round-trips get_family into the flat realtime form", () => {
    const chat = getToolDefinitions({ familyRead: true });
    const source = chat.find(
      (t) => t.type === "function" && t.function.name === "get_family",
    );
    expect(source?.type).toBe("function");
    if (source?.type !== "function") return;

    const flat = toRealtimeTools(chat).find((t) => t.name === "get_family");
    expect(flat).toEqual({
      type: "function",
      name: "get_family",
      description: source.function.description,
      parameters: source.function.parameters,
    });
  });

  it("keeps every function tool, in order", () => {
    const chat = getToolDefinitions({ writeCards: true, familyRead: true });
    expect(toRealtimeTools(chat).map((t) => t.name)).toEqual(
      chat.map((t) => (t.type === "function" ? t.function.name : "")),
    );
  });
});

describe("voiceToolOptions", () => {
  it("never sets familyCard, even when the app can draw it", () => {
    const opts = voiceToolOptions(
      cap(["pantry", "goals", "reminders", "family", "family_allergy"]),
      true,
    );
    expect(opts.familyCard).toBeUndefined();
    expect(opts).toEqual({
      writeCards: true,
      pantryCard: true,
      goalsCard: true,
      remindersCard: true,
      familyAllergyCard: true,
      familyRead: true,
    });
  });

  it("always sets writeCards and passes familyRead through", () => {
    expect(voiceToolOptions(cap([]), false)).toEqual({
      writeCards: true,
      familyRead: false,
    });
  });

  it("does not offer add_family_member", () => {
    const tools = getToolDefinitions(
      voiceToolOptions(cap(["family", "family_allergy"]), true),
    );
    const names = tools.map((t) =>
      t.type === "function" ? t.function.name : "",
    );
    expect(names).not.toContain("add_family_member");
    expect(names).toContain("get_family");
    // The privacy page doesn't say that a call looks back.
    expect(names).not.toContain("search_history");
  });
});

describe("CONFIRM_CARD_TOOL", () => {
  it("is a flat realtime tool taking one cardId", () => {
    expect(CONFIRM_CARD_TOOL).toMatchObject({
      type: "function",
      name: "confirm_card",
      parameters: {
        type: "object",
        properties: { cardId: { type: "string" } },
        required: ["cardId"],
      },
    });
  });

  it("is voice only: the chat's tools never include it", () => {
    const names = getToolDefinitions({
      writeCards: true,
      pantryCard: true,
      goalsCard: true,
      remindersCard: true,
      familyCard: true,
      familyAllergyCard: true,
      familyRead: true,
    }).map((t) => (t.type === "function" ? t.function.name : ""));
    expect(names).not.toContain("confirm_card");
  });
});

describe("buildVoiceSession", () => {
  it("uses the plan's model, voice, transcription and turn settings", () => {
    const tools = [
      { type: "function" as const, name: "get_family", parameters: {} },
    ];
    const session = buildVoiceSession({ instructions: "Be kind.", tools });
    expect(session).toEqual({
      type: "realtime",
      model: REALTIME_VOICE_MODEL,
      instructions: "Be kind.",
      tools,
      audio: {
        input: {
          transcription: { model: "gpt-4o-mini-transcribe" },
          noise_reduction: { type: "far_field" },
          turn_detection: {
            type: "semantic_vad",
            create_response: false,
            interrupt_response: true,
          },
        },
        output: { voice: "marin" },
      },
    });
  });

  it("never lets the model reply on its own (create_response: false)", () => {
    const session = buildVoiceSession({ instructions: "", tools: [] });
    expect(session.audio?.input?.turn_detection).toMatchObject({
      create_response: false,
    });
  });
});

describe("buildVoiceInstructions", () => {
  const out = buildVoiceInstructions("CHAT PROMPT");

  it("starts with the chat prompt unchanged", () => {
    expect(out.startsWith("CHAT PROMPT")).toBe(true);
  });

  it("says the voice rules in the plan's order", () => {
    const voice = out.slice("CHAT PROMPT".length);
    const marks = [
      /short spoken sentences/i,
      /Save it\?/,
      /confirm_card/,
      VOICE_LINES.allergyOnScreen,
      VOICE_LINES.familyInChat,
      /charts, comparisons or quick replies/i,
    ];
    const at = marks.map((m) =>
      typeof m === "string" ? voice.indexOf(m) : voice.search(m),
    );
    for (const i of at) expect(i).toBeGreaterThan(-1);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
  });

  // Eval 2026-12-07: "short" alone made replies drop the user's own goals
  // and the closing offer (helpfulness/personalization/tone below chat).
  it("keeps short replies specific: the user's numbers and one next step", () => {
    const line = out.split("\n").find((l) => /short spoken sentences/i.test(l));
    expect(line).toMatch(/user's own goals and numbers/);
    expect(line).toMatch(/one next step or offer/);
  });

  it("says never to confirm an allergy card", () => {
    const line = out.split("\n").find((l) => /allergy card/i.test(l));
    expect(line).toContain("never call `confirm_card`");
  });
});
