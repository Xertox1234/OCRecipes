import React, { useCallback, useMemo, useState } from "react";
import { FlatList, View, type ListRenderItemInfo } from "react-native";
import { useNavigation } from "@react-navigation/native";

import { CarouselRecipeCard, useCarouselCardWidth } from "./CarouselRecipeCard";
import { CarouselSkeleton } from "./CarouselSkeleton";
import { CarouselError } from "./CarouselError";
import {
  HORIZONTAL_CAROUSEL_LIST_PROPS,
  carouselStyles as styles,
} from "./carousel-list";
import { ThemedText } from "@/components/ThemedText";
import { useTheme } from "@/hooks/useTheme";
import { useCarouselRecipes } from "@/hooks/useCarouselRecipes";
import {
  useFavouriteRecipeIds,
  useToggleFavouriteRecipe,
} from "@/hooks/useFavouriteRecipes";
import { Spacing } from "@/constants/theme";
import type { CarouselRecipeCard as CarouselCardType } from "@shared/types/carousel";
import type { HomeScreenNavigationProp } from "@/types/navigation";

interface RecipeCarouselProps {
  /** X on a card: the screen asks why (see `useDismissReasonSheet`) and
   * hides the card only once a reason is picked. */
  onDismissRequest: (card: CarouselCardType) => void;
}

export const RecipeCarousel = React.memo(function RecipeCarousel({
  onDismissRequest,
}: RecipeCarouselProps) {
  const { theme } = useTheme();
  const snapInterval = useCarouselCardWidth() + Spacing.md;
  const navigation = useNavigation<HomeScreenNavigationProp>();
  const { data, isLoading, isError, refetch } = useCarouselRecipes();
  const { data: favouriteData } = useFavouriteRecipeIds();
  const { mutate: toggleFavourite } = useToggleFavouriteRecipe();

  const cards = data?.cards ?? [];
  // One card open at a time: opening another closes the first.
  const [expandedId, setExpandedId] = useState<number | null>(null);

  const handleToggleExpand = useCallback((card: CarouselCardType) => {
    setExpandedId((current) => (current === card.id ? null : card.id));
  }, []);

  const favouriteIdSet = useMemo(() => {
    const set = new Set<string>();
    for (const f of favouriteData?.ids ?? []) {
      set.add(`${f.recipeType}:${f.recipeId}`);
    }
    return set;
  }, [favouriteData]);

  const handlePress = useCallback(
    (card: CarouselCardType) => {
      navigation.navigate("FeaturedRecipeDetail", {
        recipeId: card.id,
        recipeType: "community",
      });
    },
    [navigation],
  );

  const handleFavourite = useCallback(
    (recipeId: number) => {
      toggleFavourite({ recipeId, recipeType: "community" });
    },
    [toggleFavourite],
  );

  const renderItem = useCallback(
    ({ item }: ListRenderItemInfo<CarouselCardType>) => (
      <CarouselRecipeCard
        card={item}
        isFavourited={favouriteIdSet.has(`community:${item.id}`)}
        onPress={handlePress}
        onDismiss={onDismissRequest}
        onFavourite={handleFavourite}
        expanded={expandedId === item.id}
        onToggleExpand={handleToggleExpand}
      />
    ),
    [
      handlePress,
      onDismissRequest,
      handleFavourite,
      handleToggleExpand,
      favouriteIdSet,
      expandedId,
    ],
  );

  const keyExtractor = useCallback(
    (item: CarouselCardType) => String(item.id),
    [],
  );

  const getItemLayout = useCallback(
    (_: unknown, index: number) => ({
      length: snapInterval,
      offset: snapInterval * index,
      index,
    }),
    [snapInterval],
  );

  if (isLoading) {
    return (
      <View style={styles.container}>
        <ThemedText type="body" style={[styles.header, { color: theme.text }]}>
          For You
        </ThemedText>
        <CarouselSkeleton />
      </View>
    );
  }

  // Distinguish a failed fetch (recoverable, show retry) from a genuinely
  // empty carousel (user dismissed all cards — render nothing).
  if (isError && cards.length === 0) {
    return (
      <View style={styles.container}>
        <ThemedText type="body" style={[styles.header, { color: theme.text }]}>
          For You
        </ThemedText>
        <CarouselError label="recipes" onRetry={() => void refetch()} />
      </View>
    );
  }

  if (cards.length === 0) {
    return null;
  }

  return (
    <View style={styles.container} accessibilityRole="list">
      <ThemedText type="body" style={[styles.header, { color: theme.text }]}>
        For You
      </ThemedText>
      <FlatList
        data={cards}
        renderItem={renderItem}
        keyExtractor={keyExtractor}
        {...HORIZONTAL_CAROUSEL_LIST_PROPS}
        snapToInterval={snapInterval}
        contentContainerStyle={styles.listContent}
        getItemLayout={getItemLayout}
        // Rows only re-render when data or extraData changes — without this a
        // tap opens the card in state but it keeps its old shape on screen.
        extraData={expandedId}
      />
    </View>
  );
});
