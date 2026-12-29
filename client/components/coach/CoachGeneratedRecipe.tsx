/**
 * A recipe the Coach wrote, in the timeline: one row that opens a part at a
 * time, folded to one line on older replies. Its allergen warning is always
 * under the row. Unlike the other cards it still acts on an older reply: a
 * recipe can be saved at any time. Save is there from the start, as on the
 * Coach's other recipe card: it saves a copy, and says which recipe.
 */
import React, { memo, useContext, useEffect, useRef, useState } from "react";
import {
  AccessibilityInfo,
  Platform,
  Pressable,
  StyleSheet,
  View,
  type ViewInstance,
} from "react-native";
import { Feather } from "@expo/vector-icons";

import { FallbackImage } from "@/components/FallbackImage";
import {
  Button,
  ExpandCard,
  KitText,
  Row,
  type ExpandCardPart,
} from "@/components/kit";
import { Morph } from "@/components/kit/Morph";
import { MORPH_SHOWN_MS } from "@/components/kit/motion";
import { Receipt } from "@/components/kit/Receipt";
import { receiptSpoken } from "@/components/kit/receipt-utils";
import { recipeCardColors } from "@/components/recipe-chat/recipe-card-style";
import { RecipeHeart } from "@/components/recipe-chat/RecipeHeart";
import { RecipeDietTags } from "@/components/recipe-detail/RecipeDietTags";
import { ThemedText } from "@/components/ThemedText";
import { BorderRadius, Spacing } from "@/constants/theme";
import { useTheme } from "@/hooks/useTheme";
import { focusForScreenReader } from "@/lib/a11y-focus";
import { formatIngredientLine } from "@/lib/format";
import { resolveImageUrl } from "@/lib/query-client";
import { ingredientsPart, stepsPart } from "./blocks/recipe-parts";
import { CardPressContext } from "./card-press-context";
import type { GeneratedRecipe } from "./generated-recipe-utils";

interface Props {
  messageId: number;
  /** The chat the reply is in: older replies can be from another one. */
  conversationId: number;
  made: GeneratedRecipe;
  /** The newest Coach reply. */
  live: boolean;
  savedId: number | null;
  saving: boolean;
  favourited: boolean;
  onSave: (messageId: number, conversationId: number) => void;
  onFavourite: (
    messageId: number,
    conversationId: number,
    savedId: number | null,
  ) => void;
  onOpen: (recipeId: number) => void;
}

export const CoachGeneratedRecipe = memo(function CoachGeneratedRecipe(
  props: Props,
) {
  const { messageId, made, live } = props;
  const [opened, setOpened] = useState(false);
  const onPressed = useContext(CardPressContext);
  // Stays while the line becomes the card, so the chat can hold on to it.
  const slotRef = useRef<ViewInstance>(null);
  // The line a screen reader was on is replaced by the card: follow it, once
  // it has faded in (TalkBack can't land on it sooner).
  const rowRef = useRef<ViewInstance>(null);
  useEffect(() => {
    if (!opened) return;
    const timer = setTimeout(
      () => focusForScreenReader(rowRef),
      MORPH_SHOWN_MS,
    );
    return () => clearTimeout(timer);
  }, [opened]);

  const line = { action: "Recipe", subject: made.recipe.title };
  const open = live || opened;
  return (
    <View ref={slotRef} collapsable={false} style={styles.slot}>
      <Morph stage={open ? "card" : "receipt"}>
        {open ? (
          <RecipeCard
            {...props}
            cardKey={`made-${messageId}`}
            rowRef={rowRef}
          />
        ) : (
          <Pressable
            onPress={() => {
              const slot = slotRef.current;
              if (slot) onPressed?.(slot, slot);
              setOpened(true);
              // iOS reads the card as focus lands on it.
              if (Platform.OS !== "ios") {
                AccessibilityInfo.announceForAccessibility("Card opened");
              }
            }}
            accessibilityRole="button"
            accessibilityLabel={receiptSpoken(line)}
            accessibilityHint="Opens the card"
            accessibilityState={{ expanded: false }}
            style={styles.receipt}
          >
            <Receipt {...line} nested tone="info" />
          </Pressable>
        )}
      </Morph>
    </View>
  );
});

function RecipeCard({
  messageId,
  conversationId,
  made: { recipe, allergenWarning },
  live,
  savedId,
  saving,
  favourited,
  onSave,
  onFavourite,
  onOpen,
  cardKey,
  rowRef,
}: Props & { cardKey: string; rowRef: React.Ref<ViewInstance> }) {
  const onPressed = useContext(CardPressContext);
  const { title, description, dietTags = [], servings } = recipe;
  const image = resolveImageUrl(recipe.imageUrl ?? null);
  const facts = [
    recipe.difficulty,
    recipe.timeEstimate,
    `${servings} ${servings === 1 ? "serving" : "servings"}`,
  ].filter(Boolean);

  const parts: ExpandCardPart[] = [
    ingredientsPart(
      recipe.ingredients.map((i) =>
        formatIngredientLine(i.quantity, i.unit, i.name),
      ),
    ),
    stepsPart(recipe.instructions),
  ];
  if (description || dietTags.length > 0) {
    parts.push({
      id: "about",
      title: "About this recipe",
      content: (
        <>
          {description ? <KitText>{description}</KitText> : null}
          {dietTags.length > 0 ? (
            <View style={styles.tags}>
              <RecipeDietTags tags={dietTags} />
            </View>
          ) : null}
        </>
      ),
    });
  }

  return (
    <ExpandCard
      title={title}
      detail={facts.join(" · ")}
      spoken={`Recipe: ${title}. ${facts.join(", ")}`}
      picture={
        image ? (
          <FallbackImage
            source={{ uri: image }}
            style={styles.photo}
            fallbackStyle={styles.photo}
            accessibilityIgnoresInvertColors
          />
        ) : null
      }
      underRow={
        allergenWarning ? <AllergenWarning text={allergenWarning} /> : null
      }
      parts={parts}
      cardKey={cardKey}
      start={live ? "row" : "headings"}
      rowRef={rowRef}
      onOpenChange={onPressed ?? undefined}
      actions={
        <Row wrap>
          <Button
            size="compact"
            variant={savedId === null ? "primary" : "secondary"}
            haptic="confirm"
            loading={saving}
            loadingText="Saving…"
            disabled={saving || savedId !== null}
            onPress={() => onSave(messageId, conversationId)}
            accessibilityLabel={
              savedId === null ? `Save ${title} recipe` : `${title} saved`
            }
          >
            {savedId === null ? "Save" : "Saved"}
          </Button>
          {savedId !== null ? (
            <Button
              size="compact"
              onPress={() => onOpen(savedId)}
              accessibilityLabel={`Open recipe: ${title}`}
            >
              Open recipe
            </Button>
          ) : null}
          <RecipeHeart
            title={title}
            isSaved={savedId !== null}
            isSaving={saving}
            isFavourited={favourited}
            onPress={() => onFavourite(messageId, conversationId, savedId)}
          />
        </Row>
      }
    />
  );
}

/** Quiet: the screen says it once, with the recipe, when the reply arrives. */
function AllergenWarning({ text }: { text: string }) {
  const { theme } = useTheme();
  const { warning } = recipeCardColors(theme);
  return (
    // One stop of its own, after the row: an older reply can be held for its
    // menu, and Android reads loose text in it before anything else.
    <View
      accessible
      accessibilityLabel={text}
      style={[styles.warning, { backgroundColor: warning.fill }]}
    >
      <Feather
        name="alert-triangle"
        size={16}
        color={warning.text}
        accessible={false}
      />
      <ThemedText type="small" style={[styles.share, { color: warning.text }]}>
        {text}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  // The space below matches a bubble's: the next message follows directly.
  slot: { marginTop: Spacing.xs, marginBottom: Spacing.sm },
  receipt: { minHeight: 44, justifyContent: "center" },
  photo: { width: 60, height: 60, borderRadius: 30 },
  share: { flex: 1 },
  // The tags bring more space below than a part needs.
  tags: { paddingTop: Spacing.sm, marginBottom: -Spacing.md },
  warning: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
    padding: Spacing.sm,
    borderRadius: BorderRadius.xs,
  },
});
