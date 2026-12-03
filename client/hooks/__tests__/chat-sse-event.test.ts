import { describe, it, expect } from "vitest";
import {
  EMPTY_CHAT_STREAM,
  applyChatSseEvent,
  type ChatStream,
  type StreamingRecipe,
} from "../chat-sse-event";

const recipe: StreamingRecipe = {
  title: "Soup",
  description: "d",
  difficulty: "easy",
  timeEstimate: "10m",
  servings: 2,
  ingredients: [],
  instructions: [],
  dietTags: [],
};

const finder = {
  type: "recipe_offer",
  flow: {
    flowId: "2f1c8b52-6a4e-4a0e-9a0e-5b0f3f3a9c11",
    stage: "offer",
    request: "soup",
    query: { q: "soup" },
    round: 0,
    shownIds: [],
  },
};

describe("applyChatSseEvent", () => {
  it("returns no effects and an equal stream for an empty event", () => {
    const { stream, effects } = applyChatSseEvent(EMPTY_CHAT_STREAM, {});
    expect(stream).toEqual(EMPTY_CHAT_STREAM);
    expect(effects).toEqual({
      scheduleContentFlush: false,
      publishContentNow: false,
      done: false,
      error: false,
    });
  });

  it("does not mutate the stream it is given", () => {
    const before = { ...EMPTY_CHAT_STREAM };
    applyChatSseEvent(EMPTY_CHAT_STREAM, { content: "x", status: "s" });
    expect(EMPTY_CHAT_STREAM).toEqual(before);
  });

  it("status: an empty string counts, a non-string does not", () => {
    expect(
      applyChatSseEvent(EMPTY_CHAT_STREAM, { status: "" }).stream.status,
    ).toBe("");
    expect(
      applyChatSseEvent(EMPTY_CHAT_STREAM, { status: 5 }).stream.status,
    ).toBeNull();
  });

  it("content: appends and asks for a throttled flush", () => {
    const a = applyChatSseEvent(EMPTY_CHAT_STREAM, { content: "Hel" });
    const b = applyChatSseEvent(a.stream, { content: "lo" });
    expect(b.stream.content).toBe("Hello");
    expect(b.effects.scheduleContentFlush).toBe(true);
    expect(b.effects.publishContentNow).toBe(false);
  });

  it("content: an empty string is ignored", () => {
    const { effects } = applyChatSseEvent(EMPTY_CHAT_STREAM, { content: "" });
    expect(effects.scheduleContentFlush).toBe(false);
  });

  it("recipe: stored, and the allergen warning rides along with it", () => {
    const { stream } = applyChatSseEvent(EMPTY_CHAT_STREAM, {
      recipe,
      allergenWarning: "Contains nuts",
    });
    expect(stream.recipe).toBe(recipe);
    expect(stream.allergenWarning).toBe("Contains nuts");
  });

  it("allergenWarning without a recipe is ignored; a later recipe keeps it", () => {
    const first = applyChatSseEvent(EMPTY_CHAT_STREAM, {
      allergenWarning: "Contains nuts",
    });
    expect(first.stream.allergenWarning).toBeNull();
    const withWarning = applyChatSseEvent(EMPTY_CHAT_STREAM, {
      recipe,
      allergenWarning: "Contains nuts",
    });
    const again = applyChatSseEvent(withWarning.stream, { recipe });
    expect(again.stream.allergenWarning).toBe("Contains nuts");
  });

  it("imageUrl: sets it on the recipe; with no recipe the recipe stays null", () => {
    const base: ChatStream = { ...EMPTY_CHAT_STREAM, recipe };
    expect(applyChatSseEvent(base, { imageUrl: "u" }).stream.recipe).toEqual({
      ...recipe,
      imageUrl: "u",
    });
    expect(
      applyChatSseEvent(EMPTY_CHAT_STREAM, { imageUrl: "u" }).stream.recipe,
    ).toBeNull();
  });

  it("imageUnavailable: nulls the recipe image; with no recipe stays null", () => {
    const withImage: ChatStream = {
      ...EMPTY_CHAT_STREAM,
      recipe: { ...recipe, imageUrl: "u" },
    };
    expect(
      applyChatSseEvent(withImage, { imageUnavailable: true }).stream.recipe,
    ).toEqual({ ...recipe, imageUrl: null });
    expect(
      applyChatSseEvent(EMPTY_CHAT_STREAM, { imageUnavailable: true }).stream
        .recipe,
    ).toBeNull();
  });

  it("finder: a valid block is stored, a malformed one is dropped", () => {
    expect(
      applyChatSseEvent(EMPTY_CHAT_STREAM, { finder: { nope: 1 } }).stream
        .finder,
    ).toBeNull();
    expect(
      applyChatSseEvent(EMPTY_CHAT_STREAM, { finder }).stream.finder,
    ).toMatchObject({ type: "recipe_offer" });
  });

  it("safety_override: replaces content, clears recipe and warning, keeps finder and status", () => {
    const stream: ChatStream = {
      content: "unsafe",
      recipe,
      finder: null,
      allergenWarning: "w",
      status: "searching",
    };
    const out = applyChatSseEvent(stream, { safety_override: "Safe text" });
    expect(out.stream).toEqual({
      content: "Safe text",
      recipe: null,
      finder: null,
      allergenWarning: null,
      status: "searching",
    });
    expect(out.effects.publishContentNow).toBe(true);
  });

  it("safety_override: an empty string still overrides", () => {
    const out = applyChatSseEvent(
      { ...EMPTY_CHAT_STREAM, content: "unsafe" },
      { safety_override: "" },
    );
    expect(out.stream.content).toBe("");
    expect(out.effects.publishContentNow).toBe(true);
  });

  it("content + safety_override in one event: override wins", () => {
    const out = applyChatSseEvent(EMPTY_CHAT_STREAM, {
      content: "x",
      safety_override: "Safe",
    });
    expect(out.stream.content).toBe("Safe");
    expect(out.effects.scheduleContentFlush).toBe(true);
    expect(out.effects.publishContentNow).toBe(true);
  });

  it("done: flagged, and combines with finder and content in one event", () => {
    const out = applyChatSseEvent(EMPTY_CHAT_STREAM, {
      finder,
      content: "offer",
      done: true,
    });
    expect(out.stream.content).toBe("offer");
    expect(out.stream.finder).not.toBeNull();
    expect(out.effects.done).toBe(true);
    expect(out.effects.scheduleContentFlush).toBe(true);
  });

  it("error: flagged; done + error in one event flags both", () => {
    expect(
      applyChatSseEvent(EMPTY_CHAT_STREAM, { error: "boom" }).effects.error,
    ).toBe(true);
    const both = applyChatSseEvent(EMPTY_CHAT_STREAM, {
      done: true,
      error: "boom",
    });
    expect(both.effects.done).toBe(true);
    expect(both.effects.error).toBe(true);
  });
});
