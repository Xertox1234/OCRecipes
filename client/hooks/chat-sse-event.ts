import {
  finderBlockSchema,
  type FinderBlock,
} from "@shared/schemas/recipe-finder";

/** Recipe data from SSE recipe card event */
export interface StreamingRecipe {
  title: string;
  description: string;
  difficulty: string;
  timeEstimate: string;
  servings: number;
  ingredients: { name: string; quantity: string; unit: string }[];
  instructions: string[];
  dietTags: string[];
  imageUrl?: string | null;
}

/** The SSE event fields `sendMessage` reads (everything is optional). */
export interface ChatSseEvent {
  status?: unknown;
  finder?: unknown;
  recipe?: StreamingRecipe;
  allergenWarning?: string;
  imageUrl?: string;
  imageUnavailable?: boolean;
  content?: string;
  /** Server screened the reply as unsafe: replace everything streamed so far. */
  safety_override?: string;
  done?: boolean;
  error?: unknown;
}

/** Everything one chat reply has delivered so far. */
export interface ChatStream {
  content: string;
  recipe: StreamingRecipe | null;
  finder: FinderBlock | null;
  allergenWarning: string | null;
  status: string | null;
}

export const EMPTY_CHAT_STREAM: ChatStream = {
  content: "",
  recipe: null,
  finder: null,
  allergenWarning: null,
  status: null,
};

/** Work the hook performs after applying an event (the reducer stays pure). */
export interface ChatSseEffects {
  /** Content arrived: arm the throttled (16 ms) publish. */
  scheduleContentFlush: boolean;
  /** Publish content to state immediately (safety override). */
  publishContentNow: boolean;
  /** The reply finished: flush content, invalidate queries. */
  done: boolean;
  /** The server reported an application error. */
  error: boolean;
}

/**
 * Applies one SSE event to the stream. Each field is handled independently and
 * in this order, because one event can carry several (e.g. finder + content +
 * done). Never mutates its input.
 */
export function applyChatSseEvent(
  stream: ChatStream,
  data: ChatSseEvent,
): { stream: ChatStream; effects: ChatSseEffects } {
  const next: ChatStream = { ...stream };
  const effects: ChatSseEffects = {
    scheduleContentFlush: false,
    publishContentNow: false,
    done: false,
    error: false,
  };

  if (typeof data.status === "string") {
    next.status = data.status;
  }
  if (data.finder) {
    // An old or malformed block is dropped, never rendered.
    const parsed = finderBlockSchema.safeParse(data.finder);
    if (parsed.success) next.finder = parsed.data;
  }
  if (data.recipe) {
    next.recipe = data.recipe;
    if (data.allergenWarning) next.allergenWarning = data.allergenWarning;
  }
  if (data.imageUrl) {
    next.recipe = next.recipe
      ? { ...next.recipe, imageUrl: data.imageUrl }
      : null;
  }
  if (data.imageUnavailable) {
    next.recipe = next.recipe ? { ...next.recipe, imageUrl: null } : null;
  }
  if (data.content) {
    next.content += data.content;
    effects.scheduleContentFlush = true;
  }
  if (typeof data.safety_override === "string") {
    next.content = data.safety_override;
    next.recipe = null;
    next.allergenWarning = null;
    effects.publishContentNow = true;
  }
  if (data.done) effects.done = true;
  if (data.error) effects.error = true;

  return { stream: next, effects };
}
