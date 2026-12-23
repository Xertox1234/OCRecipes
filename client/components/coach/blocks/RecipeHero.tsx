/**
 * Coach v2 recipe hero (Phase 3, PR 6): the recipe card in the new Coach
 * home. A preview (photo, title, time, calories) that morphs in place into
 * the full recipe: yield chips, ingredients scaled to the yield, steps, and
 * Add to plan, Add to groceries and Start cooking. The full recipe is read
 * from the recipe page's own query, so opening the page later is instant.
 *
 * Plan and grocery adds are writes: they ask the Coach, which answers with
 * its plan or grocery card for the user to confirm. Like today's recipe
 * card, no allergen label (the block carries no ingredient data; see
 * RecipeCard.tsx). Draws a community recipe (`recipe_card`) and one of the
 * user's own (`my_recipe`), which are read and opened by different ids.
 * Spec: docs/superpowers/specs/2026-12-16-coach-v2-phase3-showoff-design.md
 */
import React, { useEffect, useState } from "react";
import { AccessibilityInfo, StyleSheet, View } from "react-native";
import { useQuery } from "@tanstack/react-query";

import { FallbackImage } from "@/components/FallbackImage";
import {
  Button,
  ChoiceChips,
  KitText,
  Morph,
  Row,
  SkeletonCard,
  Stack,
} from "@/components/kit";
import { BorderRadius, Spacing } from "@/constants/theme";
import { useTheme } from "@/hooks/useTheme";
import { apiRequest, resolveImageUrl } from "@/lib/query-client";
import type { MyRecipeBlock, RecipeCard } from "@shared/schemas/coach-blocks";
import {
  askAddToGroceries,
  askAddToPlan,
  heroMeta,
  scaledIngredientLines,
  yieldChoices,
  type RecipeAsk,
} from "./recipe-hero-utils";

interface FullRecipe {
  servings: number | null;
  ingredients: {
    name: string;
    quantity: string | null;
    unit: string | null;
  }[];
  instructions: string[];
}

interface Props {
  block: RecipeCard | MyRecipeBlock;
  /** Opens screens (cook mode, the recipe page). Absent: read-only. */
  onAction?: (action: Record<string, unknown>) => void;
  /**
   * Sends the user's message to the Coach. Absent: read-only. A promise
   * that resolves false means it did not go, so the ask is offered again.
   */
  onAsk?: (message: string, which: RecipeAsk) => void | Promise<boolean>;
  /** Asks already sent, kept by the screen: the list unmounts rows. */
  asked?: ReadonlySet<RecipeAsk>;
  /** A Coach reply is on its way: the asks wait for it. */
  busy?: boolean;
}

export default function RecipeHero({
  block,
  onAction,
  onAsk,
  asked: sentAsks,
  busy,
}: Props) {
  const { theme } = useTheme();
  const { recipe } = block;
  const [open, setOpen] = useState(false);
  const [servings, setServings] = useState<number | null>(null);
  // Each ask goes once: a second tap would draw a second card to confirm.
  const [tapped, setTapped] = useState<ReadonlySet<RecipeAsk>>(new Set());
  const asked = (which: RecipeAsk) =>
    tapped.has(which) || (sentAsks?.has(which) ?? false);
  // Every `recipe_card` source is a community recipe id (as in RecipeCard).
  const own = block.type === "my_recipe";
  const full = useQuery<FullRecipe>({
    // The recipe page's and cook mode's own keys (see useCookRecipe).
    ...(own
      ? {
          queryKey: ["/api/meal-plan/recipes", recipe.recipeId],
          queryFn: async () => {
            const res = await apiRequest(
              "GET",
              `/api/meal-plan/recipes/${recipe.recipeId}`,
            );
            return res.json();
          },
        }
      : { queryKey: [`/api/recipes/${recipe.recipeId}`] }),
    enabled: open && recipe.recipeId > 0,
    meta: { silentError: true },
  });
  const meta = heroMeta(
    block.type === "my_recipe"
      ? {
          ...block.recipe,
          prepTime:
            block.recipe.minutes === null
              ? null
              : `${block.recipe.minutes} min`,
        }
      : block.recipe,
  );
  const image = resolveImageUrl(recipe.imageUrl);
  const params = {
    recipeId: recipe.recipeId,
    recipeType: own ? "mealPlan" : "community",
  };
  const status = !open
    ? "closed"
    : full.isError
      ? "error"
      : full.data
        ? "ready"
        : "loading";

  // Say what arrived, not that the card opened onto a skeleton.
  useEffect(() => {
    if (status === "ready") {
      AccessibilityInfo.announceForAccessibility("Full recipe loaded");
    } else if (status === "error") {
      AccessibilityInfo.announceForAccessibility("The full recipe didn't load");
    }
  }, [status]);

  const ask = (which: RecipeAsk, message: string) => {
    setTapped((prev) => new Set(prev).add(which));
    AccessibilityInfo.announceForAccessibility("Asking the Coach");
    const giveBack = () =>
      setTapped((prev) => {
        const next = new Set(prev);
        next.delete(which);
        return next;
      });
    // It did not go (no chat, another send under way, or it threw): offer
    // it again.
    void Promise.resolve(onAsk?.(message, which)).then((sent) => {
      if (sent === false) giveBack();
    }, giveBack);
  };

  const body = () => {
    if (status === "error") {
      return (
        <Stack gap="sm">
          <KitText variant="secondary">
            The full recipe didn&apos;t load here.
          </KitText>
          {onAction ? (
            <Button
              variant="secondary"
              size="compact"
              onPress={() =>
                onAction({
                  type: "navigate",
                  screen: "FeaturedRecipeDetail",
                  params,
                })
              }
              accessibilityLabel="Open the recipe page"
            >
              Open the recipe page
            </Button>
          ) : null}
        </Stack>
      );
    }
    if (!full.data)
      return <SkeletonCard label="Getting the recipe" lines={4} />;
    // A recipe with no stated yield shows its own amounts, unscaled.
    const base =
      full.data.servings && full.data.servings > 0 ? full.data.servings : null;
    const chosen = base == null ? null : (servings ?? base);
    const lines =
      base == null || chosen == null
        ? scaledIngredientLines(full.data.ingredients, 1, 1)
        : scaledIngredientLines(full.data.ingredients, base, chosen);
    // One of the user's own may have been saved without either.
    const hasSteps = full.data.instructions.some((s) => s.trim().length > 0);
    const hasIngredients = lines.length > 0;
    return (
      <Stack gap="md">
        {!hasSteps && !hasIngredients ? (
          <KitText variant="secondary">
            No ingredients or steps were saved with this one.
          </KitText>
        ) : null}
        {hasIngredients && base != null && chosen != null ? (
          <ChoiceChips
            label="Servings"
            choices={yieldChoices(base).map((n) => ({
              value: String(n),
              label: `${n} ${n === 1 ? "serving" : "servings"}`,
            }))}
            selected={String(chosen)}
            onChange={(v) => setServings(Number(v))}
          />
        ) : null}
        {hasIngredients ? (
          <Stack gap="xs">
            <View accessibilityRole="header">
              <KitText variant="caption">Ingredients</KitText>
            </View>
            {lines.map((line, i) => (
              <KitText key={`${i}-${line}`}>{line}</KitText>
            ))}
          </Stack>
        ) : null}
        {hasSteps ? (
          <Stack gap="xs">
            <View accessibilityRole="header">
              <KitText variant="caption">Steps</KitText>
            </View>
            {full.data.instructions.map((step, i) => (
              <View
                key={`${i}-${step}`}
                style={styles.step}
                accessible
                accessibilityLabel={`Step ${i + 1}. ${step}`}
              >
                <KitText variant="secondary">{`${i + 1}`}</KitText>
                <View style={styles.stepText}>
                  <KitText>{step}</KitText>
                </View>
              </View>
            ))}
          </Stack>
        ) : null}
        {onAsk || onAction ? (
          <Row wrap>
            {onAction && hasSteps ? (
              <Button
                size="compact"
                onPress={() =>
                  onAction({
                    type: "navigate",
                    screen: "CookMode",
                    // The amounts follow the yield picked here.
                    params: {
                      ...params,
                      title: recipe.title,
                      servings: chosen,
                    },
                  })
                }
                accessibilityLabel={`Start cooking ${recipe.title}`}
              >
                Start cooking
              </Button>
            ) : null}
            {onAsk ? (
              <>
                <Button
                  variant="secondary"
                  size="compact"
                  disabled={busy || asked("plan")}
                  onPress={() => ask("plan", askAddToPlan(recipe.title))}
                >
                  {asked("plan") ? "Asked the Coach" : "Add to plan"}
                </Button>
                {hasIngredients ? (
                  <Button
                    variant="secondary"
                    size="compact"
                    disabled={busy || asked("groceries")}
                    onPress={() =>
                      ask(
                        "groceries",
                        askAddToGroceries(recipe.title, chosen, lines),
                      )
                    }
                  >
                    {asked("groceries")
                      ? "Asked the Coach"
                      : "Add to groceries"}
                  </Button>
                ) : null}
              </>
            ) : null}
          </Row>
        ) : null}
      </Stack>
    );
  };

  // The photo, title and toggle stay mounted; only the body morphs, so a
  // screen reader keeps its place on the toggle and the photo doesn't reload.
  return (
    <View style={[styles.card, { backgroundColor: theme.backgroundSecondary }]}>
      <Stack gap="md">
        {image ? (
          <FallbackImage
            source={{ uri: image }}
            style={[styles.image, open && styles.imageOpen]}
            fallbackStyle={[styles.image, open && styles.imageOpen]}
            accessibilityIgnoresInvertColors
          />
        ) : null}
        <View
          accessible
          accessibilityRole="header"
          accessibilityLabel={[`Recipe: ${recipe.title}`, meta.spoken]
            .filter(Boolean)
            .join(". ")}
        >
          <KitText variant="title">{recipe.title}</KitText>
          {meta.text ? (
            <KitText variant="secondary">{meta.text}</KitText>
          ) : null}
        </View>
        <Morph stage={status === "ready" ? "full" : status}>
          {open ? body() : null}
        </Morph>
        <Button
          variant="ghost"
          size="compact"
          onPress={() => setOpen(!open)}
          expanded={open}
          accessibilityLabel={`Full recipe, ${recipe.title}`}
        >
          {open ? "Show less" : "Show recipe"}
        </Button>
      </Stack>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: BorderRadius.card,
    padding: Spacing.md,
    marginTop: Spacing.sm,
  },
  image: {
    width: "100%",
    height: 120,
    borderRadius: BorderRadius.sm,
  },
  imageOpen: { height: 180 },
  step: { flexDirection: "row", gap: Spacing.sm },
  stepText: { flex: 1 },
});
