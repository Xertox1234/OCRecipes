/**
 * Coach v2 home: saving and favouriting the recipes the Coach wrote (Phase 4,
 * step 8). Kept by the screen, because the list unmounts rows it scrolls
 * past. The same rules as today's Coach: the heart of an unsaved recipe saves
 * it first (owner ruling 2026-09-29). No plan check: saving makes no AI call.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AccessibilityInfo } from "react-native";
import { useNavigation } from "@react-navigation/native";
import { useQueryClient } from "@tanstack/react-query";
import * as Haptics from "expo-haptics";

import { useToast } from "@/context/ToastContext";
import { useSaveRecipeFromChat } from "@/hooks/useChat";
import { refreshCoachTimeline } from "@/hooks/useCoachTimeline";
import { COACH_DAYS_KEY } from "@/lib/query-keys";
import {
  useAddFavouriteRecipe,
  useFavouriteRecipeIds,
  useToggleFavouriteRecipe,
} from "@/hooks/useFavouriteRecipes";
import { useHaptics } from "@/hooks/useHaptics";
import { shouldSurfaceMutationError } from "@/lib/query-client";
import { SAVED_ITEMS_FULL_MESSAGE } from "@/lib/saved-items-full";
import type { CoachChatNavigationProp } from "@/types/navigation";

export function useCoachHomeRecipes({
  loaded,
  newestReplyId,
  newestRecipe,
}: {
  /** The chat has been read: replies from here on are new. */
  loaded: boolean;
  newestReplyId: number | null;
  /** The newest reply's recipe, when it carries one. */
  newestRecipe: { title: string; allergenWarning: string | null } | null;
}) {
  const queryClient = useQueryClient();
  const navigation = useNavigation<CoachChatNavigationProp>();
  const haptics = useHaptics();
  const toast = useToast();
  const { mutateAsync: saveRecipe } = useSaveRecipeFromChat();
  const { mutate: toggleFavourite } = useToggleFavouriteRecipe();
  const addFavourite = useAddFavouriteRecipe();
  const { data: favourites } = useFavouriteRecipeIds();

  // By message. A saved copy the chat already knows comes with the message.
  const [savedIds, setSavedIds] = useState<ReadonlyMap<number, number>>(
    () => new Map(),
  );
  const [savingIds, setSavingIds] = useState<ReadonlySet<number>>(
    () => new Set(),
  );
  // Read at the tap: a second one can come before the row is drawn again.
  const saving = useRef(new Set<number>());

  const favouriteIds = useMemo<ReadonlySet<number>>(
    () =>
      new Set(
        favourites?.ids
          .filter((f) => f.recipeType === "community")
          .map((f) => f.recipeId),
      ),
    [favourites],
  );

  // The cards stay quiet, as the list draws them again on every scroll: a
  // recipe is said once, when its reply arrives.
  const lastReply = useRef<number | null | undefined>(undefined);
  useEffect(() => {
    if (!loaded) return;
    const before = lastReply.current;
    lastReply.current = newestReplyId;
    if (before === undefined || newestReplyId === null || !newestRecipe) return;
    if (before !== null && newestReplyId <= before) return;
    const { title, allergenWarning } = newestRecipe;
    AccessibilityInfo.announceForAccessibility(
      `Recipe ready: ${title}` +
        (allergenWarning ? `. Allergen warning: ${allergenWarning}` : ""),
    );
  }, [loaded, newestReplyId, newestRecipe]);

  /** The saved recipe's id; null when nothing was saved. */
  const save = async (
    messageId: number,
    conversationId: number,
  ): Promise<number | null> => {
    if (saving.current.has(messageId)) return null;
    saving.current.add(messageId);
    setSavingIds(new Set(saving.current));
    const saved = await saveRecipe({ messageId, conversationId }).catch(
      (err: unknown) => {
        haptics.notification(Haptics.NotificationFeedbackType.Error);
        // The app's own message covers the rest.
        if (!shouldSurfaceMutationError(err, undefined)) {
          toast.error("Couldn't save the recipe. Try again.");
        }
        return null;
      },
    );
    saving.current.delete(messageId);
    setSavingIds(new Set(saving.current));
    if (!saved) return null;
    setSavedIds((prev) => new Map(prev).set(messageId, saved.id));
    if (saved.savedItemStatus === "limit_reached") {
      // Info toasts are silent, but the save still worked.
      haptics.notification(Haptics.NotificationFeedbackType.Success);
      toast.info(SAVED_ITEMS_FULL_MESSAGE);
    } else {
      toast.success("Recipe saved");
    }
    void refreshCoachTimeline(queryClient);
    void queryClient.invalidateQueries({ queryKey: COACH_DAYS_KEY });
    return saved.id;
  };

  const favourite = async (
    messageId: number,
    conversationId: number,
    savedId: number | null,
  ) => {
    if (savedId !== null) {
      toggleFavourite({ recipeId: savedId, recipeType: "community" });
      return;
    }
    const id = await save(messageId, conversationId);
    if (id === null) return;
    // The favourite's own hook says when it failed; the save stands.
    await addFavourite({ recipeId: id, recipeType: "community" }).catch(
      () => undefined,
    );
  };

  // The newest of each, so the handlers stay the same for every row.
  const latest = useRef({ save, favourite });
  useEffect(() => {
    latest.current = { save, favourite };
  });
  const onSave = useCallback((messageId: number, conversationId: number) => {
    void latest.current.save(messageId, conversationId);
  }, []);
  const onFavourite = useCallback(
    (messageId: number, conversationId: number, savedId: number | null) => {
      void latest.current.favourite(messageId, conversationId, savedId);
    },
    [],
  );
  const onOpen = useCallback(
    (recipeId: number) =>
      navigation.navigate("FeaturedRecipeDetail", {
        recipeId,
        recipeType: "community",
      }),
    [navigation],
  );

  return {
    savedIds,
    savingIds,
    favouriteIds,
    onSave,
    onFavourite,
    onOpen,
  };
}
