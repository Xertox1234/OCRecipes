import { useCallback } from "react";
import { useQueryClient } from "@tanstack/react-query";

import { apiRequest } from "@/lib/query-client";
import { tokenStorage } from "@/lib/token-storage";
import { settleJob, startJob } from "@/lib/jobs";
import type { ImportedRecipeData } from "@shared/types/recipe-import";
import {
  dropIfRunning,
  generationErrorCopy,
  isClientRejection,
  sessionMatch,
  withDeadline,
  type GenerationDeps,
  type SessionMatch,
} from "./useGenerateRecipeInBackground";
import {
  isPendingGeneration,
  setHeldRecipeDraft,
  setPendingGeneration,
  type HeldRecipeDraft,
} from "./useGeneratedRecipeNotices";

type ReturnToMealPlan = NonNullable<HeldRecipeDraft["returnToMealPlan"]>;

/**
 * The request itself, as a plain module function (React Compiler cannot lower
 * the try/catch/finally; see useGenerateRecipeInBackground). The caller has
 * already flagged "mealPlan" as pending.
 *
 * Unlike the photo sheet, this route returns an UNSAVED draft (spec §5b): on
 * success the draft is held on the device and the pill opens it; on
 * ANY failure nothing exists server-side, so the copy is a plain error — never
 * "check Saved items".
 */
export async function runDraftGeneration(
  { queryClient, job }: GenerationDeps,
  prompt: string,
  returnToMealPlan: ReturnToMealPlan | undefined,
): Promise<void> {
  let token: string | null = null;
  let session: SessionMatch = "unknown";
  try {
    token = await tokenStorage.get();
    const res = await withDeadline((signal) =>
      apiRequest(
        "POST",
        "/api/meal-plan/recipes/generate",
        { prompt },
        { signal },
        token,
      ),
    );
    const prefill = (await res.json()) as ImportedRecipeData;
    session = await sessionMatch(token);
    if (session !== "same") return;
    setHeldRecipeDraft(queryClient, { prefill, returnToMealPlan });
    settleJob(job, {
      state: "ready",
      words: "Your draft is ready",
      target: { kind: "draft" },
    });
  } catch (err) {
    session = await sessionMatch(token);
    if (session !== "same") return;
    settleJob(job, {
      state: "failed",
      words: isClientRejection(err)
        ? generationErrorCopy(err)
        : "Couldn't generate the recipe",
    });
  } finally {
    dropIfRunning(job);
    if (session !== "different") {
      setPendingGeneration(queryClient, "mealPlan", false);
    }
  }
}

/**
 * Generate a meal-plan recipe draft WITHOUT holding the screen: `start`
 * returns at once and the screen goes back to the plan; the draft arrives as
 * the pill ("Your draft is ready") and, if that is put away, as a banner on
 * the generate screen. One at a time for this entry point
 * (owner ruling 2026-10-17); independent of the photo sheet's flag.
 */
export function useRecipeGenerate(): {
  start: (prompt: string, returnToMealPlan?: ReturnToMealPlan) => void;
} {
  const queryClient = useQueryClient();

  const start = useCallback(
    (prompt: string, returnToMealPlan?: ReturnToMealPlan) => {
      if (isPendingGeneration(queryClient, "mealPlan")) return;
      setPendingGeneration(queryClient, "mealPlan", true);
      const job = startJob({
        kind: "draft",
        words: "Making your draft",
        topic: "draft",
      });
      void runDraftGeneration({ queryClient, job }, prompt, returnToMealPlan);
    },
    [queryClient],
  );

  return { start };
}
