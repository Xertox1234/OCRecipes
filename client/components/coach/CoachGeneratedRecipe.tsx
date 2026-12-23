/**
 * Coach v2: a recipe the Coach wrote, in the timeline (Phase 4, step 8).
 * Today's recipe card, open on the newest reply and folded to one line on
 * older ones. Unlike the other cards it still acts on an older reply: a
 * recipe can be saved at any time.
 */
import React, { memo, useEffect, useRef, useState } from "react";
import {
  AccessibilityInfo,
  Platform,
  Pressable,
  StyleSheet,
  View,
  type ViewInstance,
} from "react-native";

import { Button } from "@/components/kit";
import { Morph } from "@/components/kit/Morph";
import { Receipt } from "@/components/kit/Receipt";
import { receiptSpoken } from "@/components/kit/receipt-utils";
import { RecipeCard } from "@/components/recipe-chat/RecipeCard";
import { Spacing } from "@/constants/theme";
import { focusForScreenReader } from "@/lib/a11y-focus";
import type { GeneratedRecipe } from "./generated-recipe-utils";

export const CoachGeneratedRecipe = memo(function CoachGeneratedRecipe({
  messageId,
  conversationId,
  made,
  live,
  savedId,
  saving,
  favourited,
  onSave,
  onFavourite,
  onOpen,
}: {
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
}) {
  const [opened, setOpened] = useState(false);
  // The line a screen reader was on is replaced by the card: follow it.
  const cardRef = useRef<ViewInstance>(null);
  useEffect(() => {
    if (opened) focusForScreenReader(cardRef);
  }, [opened]);

  const { title } = made.recipe;
  const parts = { action: "Recipe", subject: title };
  const open = live || opened;
  return (
    <View style={styles.slot}>
      <Morph stage={open ? "card" : "receipt"}>
        {open ? (
          // collapsable={false}: Android would flatten a bare View away and
          // leave the ref with no native view to focus.
          <View ref={cardRef} collapsable={false} style={styles.card}>
            <RecipeCard
              recipe={made.recipe}
              allergenWarning={made.allergenWarning}
              quiet
              isSaved={savedId !== null}
              isSaving={saving}
              onSave={() => onSave(messageId, conversationId)}
              isFavourited={favourited}
              onFavourite={() =>
                onFavourite(messageId, conversationId, savedId)
              }
            />
            {savedId !== null ? (
              <Button
                variant="secondary"
                onPress={() => onOpen(savedId)}
                accessibilityLabel={`Open recipe: ${title}`}
              >
                Open recipe
              </Button>
            ) : null}
          </View>
        ) : (
          <Pressable
            onPress={() => {
              setOpened(true);
              // iOS reads the card as focus lands on it.
              if (Platform.OS !== "ios") {
                AccessibilityInfo.announceForAccessibility("Card opened");
              }
            }}
            accessibilityRole="button"
            accessibilityLabel={receiptSpoken(parts)}
            accessibilityHint="Opens the card"
            accessibilityState={{ expanded: false }}
            style={styles.receipt}
          >
            <Receipt {...parts} nested tone="info" />
          </Pressable>
        )}
      </Morph>
    </View>
  );
});

const styles = StyleSheet.create({
  // The space below matches a bubble's: the next message follows directly.
  slot: { marginTop: Spacing.xs, marginBottom: Spacing.sm },
  card: { gap: Spacing.sm },
  receipt: { minHeight: 44, justifyContent: "center" },
});
