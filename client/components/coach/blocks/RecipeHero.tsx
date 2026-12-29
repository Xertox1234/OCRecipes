/**
 * The Coach's recipe card. It arrives as one row (photo, title, time,
 * calories, protein) and opens a part at a time: servings, ingredients scaled
 * to them, steps, and what else can be done with it. Try again, Save and Make
 * are under it. The recipe is read when the card arrives, from the recipe
 * page's own query, so its parts and the page open at once.
 *
 * Plan and grocery adds are writes: they ask the Coach, which answers with
 * its plan or grocery card for the user to confirm. No allergen label, as the
 * block carries no ingredient data (see RecipeCard.tsx). Draws a community
 * recipe (`recipe_card`) and one of the user's own (`my_recipe`), which are
 * read and opened by different ids.
 * Spec: docs/superpowers/specs/2026-12-24-line-redesign-design.md, section 6
 */
import React, { useContext, useState } from "react";
import {
  AccessibilityInfo,
  Pressable,
  StyleSheet,
  View,
  type ViewInstance,
} from "react-native";
import { Feather } from "@expo/vector-icons";
import { useQuery } from "@tanstack/react-query";

import { FallbackImage } from "@/components/FallbackImage";
import { DISABLED_OPACITY } from "@/components/button-utils";
import { CardPressContext } from "@/components/coach/card-press-context";
import { ReplyRetryContext } from "@/components/coach/reply-retry-context";
import {
  Button,
  ChoiceChips,
  ExpandCard,
  KitText,
  Row,
  useCardOpen,
  useKitHaptics,
  type ExpandCardPart,
} from "@/components/kit";
import { Spacing } from "@/constants/theme";
import { useToast } from "@/context/ToastContext";
import {
  useFavouriteRecipeIds,
  useToggleFavouriteRecipe,
} from "@/hooks/useFavouriteRecipes";
import { mealPlanRecipeDetailQueryOptions } from "@/hooks/useMealPlanRecipes";
import { useTheme } from "@/hooks/useTheme";
import { ApiError } from "@/lib/api-error";
import {
  resolveImageUrl,
  shouldSurfaceMutationError,
} from "@/lib/query-client";
import type { MyRecipeBlock, RecipeCard } from "@shared/schemas/coach-blocks";
import {
  askAddToGroceries,
  askAddToPlan,
  heroMeta,
  readFullRecipe,
  scaledIngredientLines,
  yieldChoices,
  type RecipeAsk,
} from "./recipe-hero-utils";

type OpenScreen = (action: Record<string, unknown>) => void;

interface Props {
  block: RecipeCard | MyRecipeBlock;
  /** On the newest reply: it acts. An older one can only be read. */
  live: boolean;
  /** What is open and picked is remembered by this; the list unmounts rows. */
  cardKey?: string;
  /** Opens cook mode. */
  onAction?: OpenScreen;
  /** Opens the recipe page, also from an older reply. */
  onOpenPage?: OpenScreen;
  /** Reports what was tapped, for the Coach's next answer. */
  onTap?: (control: "view" | "cook") => void;
  /** Saved from here, so its reply must stay. Call what it hands back if the
   *  save is refused. */
  onSave?: () => () => void;
  /**
   * Sends the user's message to the Coach. A promise that resolves false
   * means it did not go, so the ask is offered again.
   */
  onAsk?: (message: string, which: RecipeAsk) => void | Promise<boolean>;
  /** Asks already sent, kept by the screen: the list unmounts rows. */
  asked?: ReadonlySet<RecipeAsk>;
  /** A Coach reply is on its way: the asks wait for it. */
  busy?: boolean;
  /** Its row, for a screen reader to land on. */
  rowRef?: React.Ref<ViewInstance>;
}

export default function RecipeHero({
  block,
  live,
  cardKey,
  onAction,
  onOpenPage,
  onTap,
  onSave,
  onAsk,
  asked: sentAsks,
  busy,
  rowRef,
}: Props) {
  const { recipe } = block;
  const { open, pick } = useCardOpen(cardKey, "row");
  const onPressed = useContext(CardPressContext);
  // Each ask goes once: a second tap would draw a second card to confirm.
  const [tapped, setTapped] = useState<ReadonlySet<RecipeAsk>>(new Set());
  const asked = (which: RecipeAsk) =>
    tapped.has(which) || (sentAsks?.has(which) ?? false);
  // Every `recipe_card` source is a community recipe id (as in RecipeCard).
  const own = block.type === "my_recipe";
  // A card with no real id has no recipe to read, save or open.
  const readable = recipe.recipeId > 0;
  const full = useQuery<unknown>({
    // The recipe page's and cook mode's own keys (see useCookRecipe).
    ...(own
      ? {
          ...mealPlanRecipeDetailQueryOptions(recipe.recipeId),
          meta: { silentError: true },
        }
      : // Not silent, though the parts say it too: the recipe chat reads this
        // same key, and has only the app's message when it fails.
        { queryKey: [`/api/recipes/${recipe.recipeId}`] }),
    enabled: readable,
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
  const fullRecipe = full.data ? readFullRecipe(full.data) : null;

  const base =
    fullRecipe?.servings && fullRecipe.servings > 0
      ? fullRecipe.servings
      : null;
  // A recipe with no stated yield shows its own amounts, unscaled.
  const chosen = base === null ? null : (open.picked.servings ?? base);
  const lines = fullRecipe
    ? scaledIngredientLines(fullRecipe.ingredients, base ?? 1, chosen ?? 1)
    : [];
  // One of the user's own may have been saved without either.
  const steps = (fullRecipe?.instructions ?? []).filter((s) => s.trim());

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

  const parts: ExpandCardPart[] = [];
  if (readable && !fullRecipe) {
    const waiting = {
      content: null,
      state: full.isError || full.data ? "failed" : "loading",
      onRetry: () => void full.refetch(),
    } as const;
    parts.push(
      { id: "ingredients", title: "Ingredients", ...waiting },
      { id: "steps", title: "Steps", ...waiting },
    );
  }
  if (fullRecipe && base !== null && chosen !== null && lines.length > 0) {
    parts.push({
      id: "servings",
      title: "Servings",
      count: String(chosen),
      content: (
        <ChoiceChips
          label="Servings"
          choices={yieldChoices(base).map((n) => ({
            value: String(n),
            label: `${n} ${n === 1 ? "serving" : "servings"}`,
          }))}
          selected={String(chosen)}
          onChange={(v) => pick("servings", Number(v))}
        />
      ),
    });
  }
  if (lines.length > 0) {
    parts.push({
      id: "ingredients",
      title: "Ingredients",
      count: String(lines.length),
      content: (
        <>
          {lines.map((line, i) => (
            <View key={i} style={styles.line}>
              <KitText>{line}</KitText>
            </View>
          ))}
        </>
      ),
    });
  }
  if (steps.length > 0) {
    parts.push({
      id: "steps",
      title: "Steps",
      count: String(steps.length),
      content: (
        <>
          {steps.map((step, i) => (
            <View
              key={i}
              style={[styles.line, styles.step]}
              accessible
              accessibilityLabel={`Step ${i + 1}. ${step}`}
            >
              <KitText variant="secondary">{`${i + 1}`}</KitText>
              <View style={styles.share}>
                <KitText>{step}</KitText>
              </View>
            </View>
          ))}
        </>
      ),
    });
  }
  if (fullRecipe && lines.length === 0 && steps.length === 0) {
    parts.push({
      id: "none",
      title: "Ingredients and steps",
      content: (
        <KitText variant="secondary">
          No ingredients or steps were saved with this one.
        </KitText>
      ),
    });
  }
  const asks = live && !!onAsk;
  const page = readable && !!onOpenPage;
  if (asks || page) {
    parts.push({
      id: "more",
      title: asks ? "Plan it or shop for it" : "The recipe page",
      content: (
        <>
          {asks ? (
            <DoRow
              icon="calendar"
              label={asked("plan") ? "Asked the Coach" : "Add to plan"}
              disabled={busy || asked("plan")}
              onPress={() => ask("plan", askAddToPlan(recipe.title))}
            />
          ) : null}
          {asks && lines.length > 0 ? (
            <DoRow
              icon="shopping-cart"
              label={
                asked("groceries") ? "Asked the Coach" : "Add to groceries"
              }
              disabled={busy || asked("groceries")}
              onPress={() =>
                ask("groceries", askAddToGroceries(recipe.title, chosen, lines))
              }
            />
          ) : null}
          {page ? (
            <DoRow
              icon="book-open"
              label="Open the recipe page"
              onPress={() => {
                onTap?.("view");
                onOpenPage({
                  type: "navigate",
                  screen: "FeaturedRecipeDetail",
                  params,
                });
              }}
            />
          ) : null}
        </>
      ),
    });
  }

  return (
    <ExpandCard
      title={recipe.title}
      detail={meta.text || undefined}
      spoken={[`Recipe: ${recipe.title}`, meta.spoken]
        .filter(Boolean)
        .join(". ")}
      picture={
        image ? (
          <FallbackImage
            testID="recipe-photo"
            source={{ uri: image }}
            style={styles.photo}
            fallbackStyle={styles.photo}
            accessibilityIgnoresInvertColors
          />
        ) : null
      }
      parts={parts}
      cardKey={cardKey}
      start={live ? "row" : "headings"}
      rowRef={rowRef}
      onOpenChange={onPressed ?? undefined}
      actions={
        live ? (
          <UnderCard
            title={recipe.title}
            savedAs={!own && readable ? recipe.recipeId : null}
            onSave={onSave}
            onMake={
              onAction && steps.length > 0
                ? () => {
                    onTap?.("cook");
                    onAction({
                      type: "navigate",
                      screen: "CookMode",
                      // The amounts follow the servings picked here.
                      params: {
                        ...params,
                        title: recipe.title,
                        servings: chosen,
                      },
                    });
                  }
                : undefined
            }
          />
        ) : null
      }
    />
  );
}

/** One thing to do with the recipe, as a row of its last part. */
function DoRow({
  icon,
  label,
  disabled = false,
  onPress,
}: {
  icon: React.ComponentProps<typeof Feather>["name"];
  label: string;
  disabled?: boolean;
  onPress: () => void;
}) {
  const { theme } = useTheme();
  const haptic = useKitHaptics();
  return (
    <Pressable
      onPress={() => {
        haptic("tap");
        onPress();
      }}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      style={({ pressed }) => [
        styles.doRow,
        pressed && { backgroundColor: theme.backgroundSecondary },
        disabled && { opacity: DISABLED_OPACITY },
      ]}
    >
      <Feather name={icon} size={18} color={theme.text} accessible={false} />
      <View style={styles.share}>
        <KitText>{label}</KitText>
      </View>
    </Pressable>
  );
}

/** Try again, Save and Make. Apart, as only a live card reads favourites. */
function UnderCard({
  title,
  savedAs,
  onSave,
  onMake,
}: {
  title: string;
  /** The community recipe's id; null for one that is the user's already. */
  savedAs: number | null;
  onSave?: () => () => void;
  onMake?: () => void;
}) {
  const retry = useContext(ReplyRetryContext);
  const toast = useToast();
  const favourites = useFavouriteRecipeIds();
  const { mutateAsync: toggle } = useToggleFavouriteRecipe();
  const known = favourites.data?.ids;
  const saved = !!known?.some(
    (f) => f.recipeId === savedAs && f.recipeType === "community",
  );
  return (
    <Row wrap>
      {retry ? (
        <Button
          variant="ghost"
          size="compact"
          onPress={retry}
          accessibilityHint="Asks your question again and replaces this reply"
        >
          Try again
        </Button>
      ) : null}
      {savedAs !== null && (known || !favourites.isError) ? (
        <Button
          variant="secondary"
          size="compact"
          // The server only switches a favourite over: before the list is
          // here, a tap could take away one that was saved.
          disabled={!known}
          onPress={() => {
            // At the tap: the answer may come once this row has left the list.
            const letGo = saved ? undefined : onSave?.();
            // Its own promise: `mutate`'s callbacks are lost at a second tap,
            // or once the row is gone.
            toggle({ recipeId: savedAs, recipeType: "community" }).catch(
              (error: unknown) => {
                // The app has its own message for these, and it may have been
                // saved. A refusal would only turn the button back.
                if (shouldSurfaceMutationError(error, undefined)) return;
                letGo?.();
                // The limit has its own alert.
                if (error instanceof ApiError && error.code === "LIMIT_REACHED")
                  return;
                toast.error(
                  saved
                    ? "Couldn't remove that. Please try again."
                    : "Couldn't save that. Please try again.",
                );
              },
            );
          }}
          accessibilityLabel={
            saved ? `Saved, ${title}` : `Save ${title} to your favourites`
          }
          accessibilityHint={
            saved ? "Takes it out of your favourites" : undefined
          }
        >
          {saved ? "Saved" : "Save"}
        </Button>
      ) : null}
      {onMake ? (
        <Button
          size="compact"
          onPress={onMake}
          accessibilityLabel={`Make ${title}`}
        >
          Make
        </Button>
      ) : null}
    </Row>
  );
}

const styles = StyleSheet.create({
  photo: { width: 60, height: 60, borderRadius: 30 },
  line: { paddingVertical: Spacing.xs },
  step: { flexDirection: "row", gap: Spacing.sm },
  share: { flex: 1 },
  doRow: {
    minHeight: 48,
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.md,
  },
});
