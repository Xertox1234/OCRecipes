import { useCallback } from "react";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";

import { apiRequest } from "@/lib/query-client";
import { RECIPE_SEARCH_KEYS } from "@/lib/query-keys";
import { ApiError } from "@/lib/api-error";
import { tokenStorage } from "@/lib/token-storage";
import { dropJobs, settleJob, startJob } from "@/lib/jobs";
import { ErrorCode } from "@shared/constants/error-codes";
import type { CommunityRecipe } from "@shared/schema";
import {
  isPendingGeneration,
  markGeneratedRecipeUnread,
  setPendingGeneration,
} from "./useGeneratedRecipeNotices";

export interface GenerateRecipeInput {
  productName: string;
  barcode?: string | null;
  servings: number;
  dietPreferences: string[];
  timeConstraint?: string;
  shareToPublic: boolean;
}

/**
 * Long enough to outlive a slow first model attempt (the server's per-attempt
 * timeout is 60 s) plus the save: a reply observed at ~65 s (2026-10-18) must
 * still land as a ready recipe. Not a bound on the server, which retries a
 * hung model and then tries its fallback; a stuck generation still ends on the
 * soft path below, and the Generate button stays disabled this long.
 */
export const RECIPE_GENERATION_DEADLINE_MS = 90_000;

export const SOFT_FAILURE_COPY =
  "Couldn't confirm the recipe — check Saved items";

/**
 * Run `run` with an AbortSignal that fires after `ms`. `AbortController` +
 * `setTimeout` rather than `AbortSignal.timeout`, so the timer is cleared as
 * soon as `run` settles instead of staying pending for the full deadline.
 */
export async function withDeadline<T>(
  run: (signal: AbortSignal) => Promise<T>,
  ms: number = RECIPE_GENERATION_DEADLINE_MS,
): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await run(controller.signal);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Static, user-safe copy for a rejected generation. Never the raw
 * `ApiError.message` — that is the server body with a status prefix (see
 * docs/rules/client-state.md); branch on `.code` like `importErrorCopy`.
 */
export function generationErrorCopy(err: unknown): string {
  if (err instanceof ApiError) {
    switch (err.code) {
      case ErrorCode.DAILY_LIMIT_REACHED:
        return "Daily recipe generation limit reached";
      case ErrorCode.PREMIUM_REQUIRED:
        return "Recipe generation is a premium feature.";
      case ErrorCode.RATE_LIMITED:
        return "Too many requests. Please wait a moment and try again.";
    }
  }
  return "Couldn't generate the recipe";
}

/** A 4xx is the server declining; anything else leaves the outcome unknown. */
export function isClientRejection(err: unknown): boolean {
  return (
    err instanceof ApiError &&
    typeof err.status === "number" &&
    err.status >= 400 &&
    err.status < 500
  );
}

function invalidateRecipeLists(
  queryClient: QueryClient,
  shareToPublic: boolean,
): void {
  void queryClient.invalidateQueries({ queryKey: ["/api/saved-items"] });
  void queryClient.invalidateQueries({ queryKey: ["/api/saved-items/count"] });
  // A private generated recipe is never in recipe search.
  if (shareToPublic) {
    void queryClient.invalidateQueries({ queryKey: RECIPE_SEARCH_KEYS.all });
  }
}

export type SessionMatch = "same" | "different" | "unknown";

/**
 * Whether the session that submitted (`token`) is still the one signed in.
 * "unknown" (the token could not be read) is treated like "different" for
 * anything user-visible — stay quiet rather than risk a mark, a pill or a
 * haptic for someone else (same guard as useChat.ts) — but like "same" for
 * releasing the pending flag, or an unreadable store would leave the current
 * user's Generate button stuck.
 */
export async function sessionMatch(
  token: string | null,
): Promise<SessionMatch> {
  try {
    return (await tokenStorage.get()) === token ? "same" : "different";
  } catch {
    return "unknown";
  }
}

export interface GenerationDeps {
  queryClient: QueryClient;
  /** Its id in the list of jobs: how it ended is said there. */
  job: string;
}

/** Whatever way out the request took, it is no longer running. */
export function dropIfRunning(id: string): void {
  dropJobs((job) => job.id === id && job.state === "running");
}

/**
 * The request itself, as a plain module function: it owns the try/catch/
 * finally that React Compiler cannot lower, so the hook below stays
 * compilable (docs/solutions/code-quality/react-compiler-bails-on-a-conditional-inside-a-try-2026-10-10.md).
 * The caller has already flagged "photo" as pending.
 */
export async function runPhotoGeneration(
  { queryClient, job }: GenerationDeps,
  input: GenerateRecipeInput,
): Promise<void> {
  let token: string | null = null;
  let session: SessionMatch = "unknown";
  try {
    token = await tokenStorage.get();
    const res = await withDeadline((signal) =>
      apiRequest("POST", "/api/recipes/generate", input, { signal }, token),
    );
    const recipe = (await res.json()) as CommunityRecipe;
    session = await sessionMatch(token);
    if (session !== "same") return;
    invalidateRecipeLists(queryClient, input.shareToPublic);
    markGeneratedRecipeUnread(queryClient, recipe.id);
    settleJob(job, {
      state: "ready",
      words: "Your recipe is ready",
      target: { kind: "recipe", recipeId: recipe.id },
    });
  } catch (err) {
    session = await sessionMatch(token);
    if (session !== "same") return;
    if (isClientRejection(err)) {
      settleJob(job, { state: "failed", words: generationErrorCopy(err) });
      return;
    }
    invalidateRecipeLists(queryClient, input.shareToPublic);
    settleJob(job, {
      state: "failed",
      words: SOFT_FAILURE_COPY,
      target: { kind: "saved" },
    });
  } finally {
    dropIfRunning(job);
    if (session !== "different") {
      setPendingGeneration(queryClient, "photo", false);
    }
  }
}

/**
 * Generate a recipe from the photo-analysis sheet WITHOUT holding the sheet
 * open. `start` returns at once; the request runs to completion on its own
 * (the closure outlives the sheet's unmount), then:
 *
 *  - success → Saved items refetch, unread mark (dot on You in the menu) and
 *    the pill opens the recipe;
 *  - 4xx (limit, premium, validation) → the pill says why, static copy, nothing
 *    saved, nothing to refetch;
 *  - anything else (5xx, network, 90 s deadline) → the server may well have
 *    saved the recipe before the reply was lost, so Saved items refetch and
 *    the pill says to look there, and opens it.
 *
 * One generation at a time for this entry point (owner ruling 2026-10-17):
 * `start` is a no-op while "photo" is pending. The flag belongs to the
 * session that set it: a request that outlives a sign-out must not release
 * the flag the next session now owns (same shape as
 * docs/solutions/logic-errors/conditional-update-lock-release-must-compare-its-own-token-2026-10-13.md).
 * Spec:
 * docs/superpowers/specs/2026-10-17-recipe-generate-argon-background-completion-design.md
 */
export function useGenerateRecipeInBackground(): {
  start: (input: GenerateRecipeInput) => void;
} {
  const queryClient = useQueryClient();

  const start = useCallback(
    (input: GenerateRecipeInput) => {
      if (isPendingGeneration(queryClient, "photo")) return;
      setPendingGeneration(queryClient, "photo", true);
      const job = startJob({ kind: "recipe", words: "Making your recipe" });
      void runPhotoGeneration({ queryClient, job }, input);
    },
    [queryClient],
  );

  return { start };
}
