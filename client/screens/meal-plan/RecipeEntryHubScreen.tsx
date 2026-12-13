import { useSheetWidthStyle } from "@/hooks/useContentWidth";
import React, { useCallback, useMemo, useRef, useState } from "react";
import { StyleSheet, View, ScrollView, Pressable, Text } from "react-native";
import Animated from "react-native-reanimated";
import { Feather } from "@expo/vector-icons";
import {
  useNavigation,
  useRoute,
  usePreventRemove,
} from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import type { RouteProp } from "@react-navigation/native";
import * as Haptics from "expo-haptics";
import { BottomSheetModal, BottomSheetBackdrop } from "@gorhom/bottom-sheet";
import type { BottomSheetBackdropProps } from "@gorhom/bottom-sheet";

import { useHeaderHeight } from "@react-navigation/elements";
import {
  ImportRecipeSheetContent,
  IMPORT_RECIPE_SNAP_POINTS,
} from "@/components/meal-plan/ImportRecipeSheet";
import { BACK_ACTION_TYPES } from "@/hooks/useFromHomeBackRedirect";
import { useHaptics } from "@/hooks/useHaptics";
import { usePressScale } from "@/hooks/usePressScale";
import { useTheme } from "@/hooks/useTheme";
import { useBottomBudget } from "@/hooks/useBottomBudget";
import { useSheetBackHandler } from "@/hooks/useSheetBackHandler";
import { Spacing, BorderRadius, FontFamily } from "@/constants/theme";
import type { MealPlanStackParamList } from "@/navigation/MealPlanStackNavigator";

// Keys into the theme palette for per-card brand accents. Narrowed to the
// 5 feature-hub tokens so typos surface at compile time.
type AccentKey =
  | "accentPurple"
  | "accentAmber"
  | "accentGreen"
  | "accentBlue"
  | "accentPink";

type EntryHubNavigationProp = NativeStackNavigationProp<
  MealPlanStackParamList,
  "RecipeEntryHub"
>;
type EntryHubRouteProp = RouteProp<MealPlanStackParamList, "RecipeEntryHub">;

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

// Sheet content draws its own drag indicator — hide the library's default
// (otherwise both render). Module-level so BottomSheetModal's memo holds.
const SHEET_HANDLE_HIDDEN = { display: "none" as const };

interface CardDef {
  id: string;
  icon: React.ComponentProps<typeof Feather>["name"];
  /**
   * Key into the theme palette rather than a literal hex. Each feature-hub
   * card has an intentional brand colour (purple/amber/green/blue/pink). The
   * backing hex is defined in `client/constants/theme.ts` and can differ
   * between light/dark if needed in the future.
   */
  accent: AccentKey;
  title: string;
  description: string;
}

const CARDS: CardDef[] = [
  {
    id: "write",
    icon: "edit-2",
    accent: "accentPurple",
    title: "Write from scratch",
    description: "Type your own recipe step by step",
  },
  {
    id: "ai",
    icon: "zap",
    accent: "accentAmber",
    title: "Generate with AI",
    description: "Describe what you want, AI does the rest",
  },
  {
    id: "import",
    icon: "download",
    accent: "accentGreen",
    title: "Import a Recipe",
    description: "From a link, a photo, or your clipboard",
  },
  {
    id: "browse",
    icon: "search",
    accent: "accentPink",
    title: "Browse recipes",
    description: "Search community recipes & get ideas",
  },
];

function ActionCard({ card, onPress }: { card: CardDef; onPress: () => void }) {
  const { theme } = useTheme();
  const haptics = useHaptics();
  const {
    animatedStyle,
    onPressIn: handlePressIn,
    onPressOut: handlePressOut,
  } = usePressScale(0.97);

  const handlePress = () => {
    haptics.impact(Haptics.ImpactFeedbackStyle.Light);
    onPress();
  };

  return (
    <AnimatedPressable
      onPress={handlePress}
      onPressIn={handlePressIn}
      onPressOut={handlePressOut}
      style={[
        styles.card,
        { backgroundColor: theme.backgroundSecondary },
        animatedStyle,
      ]}
      accessibilityRole="button"
      accessibilityLabel={card.title}
      accessibilityHint={card.description}
    >
      <View
        style={[styles.iconContainer, { backgroundColor: theme[card.accent] }]}
      >
        <Feather name={card.icon} size={20} color={theme.buttonText} />
      </View>
      <View style={styles.cardContent}>
        <Text style={[styles.cardTitle, { color: theme.text }]}>
          {card.title}
        </Text>
        <Text style={[styles.cardDescription, { color: theme.textSecondary }]}>
          {card.description}
        </Text>
      </View>
      <Feather name="chevron-right" size={18} color={theme.textSecondary} />
    </AnimatedPressable>
  );
}

export default function RecipeEntryHubScreen() {
  const navigation = useNavigation<EntryHubNavigationProp>();
  const route = useRoute<EntryHubRouteProp>();
  const { theme } = useTheme();
  const bottomBudget = useBottomBudget();
  const headerHeight = useHeaderHeight();

  const returnToMealPlan = route.params?.returnToMealPlan;
  const returnToTab = route.params?.returnToTab;

  // Reached from the Profile/Coach recipe browser's "+ Add": a Back gesture
  // returns to that tab instead of dead-ending on Plan home (QA sweep #10).
  // Armed only while `returnToTab` is set; forward navigation (replace/pop by
  // the hub's own flows) is re-dispatched untouched.
  usePreventRemove(!!returnToTab, (e) => {
    if (!BACK_ACTION_TYPES.has(e.data.action.type)) {
      navigation.dispatch(e.data.action);
      return;
    }
    navigation.setParams({ returnToTab: undefined });
    navigation.getParent()?.navigate(returnToTab as "ProfileTab" | "CoachTab");
  });

  // BottomSheetModal must be declared directly in this screen component —
  // declaring it inside an imported child component silently breaks
  // .present(). Presented imperatively in the press handler (the
  // useBeverageSheet-verified shape) — the state→effect→present shape
  // silently fails on non-meal-plan screens. See docs/solutions.
  const importSheetRef = useRef<BottomSheetModal>(null);

  // Imperative host — see useSheetBackHandler's JSDoc for onSheetChange/onSheetAnimate semantics.
  const {
    onSheetChange: handleSheetChange,
    onSheetAnimate: handleSheetAnimate,
  } = useSheetBackHandler(importSheetRef);

  // Android TalkBack background focus trap (iOS already trapped via
  // accessibilityViewIsModal on the sheet's own content root, set inside
  // ImportRecipeSheetContent). Opened synchronously alongside .present() in
  // handleCardPress; released only once BottomSheetModal's own onDismiss
  // confirms the sheet has fully closed (post close-animation), the same
  // asymmetric bias useSheetBackHandler uses — never released early.
  const [isImportSheetOpen, setIsImportSheetOpen] = useState(false);
  const handleImportSheetClosed = useCallback(() => {
    setIsImportSheetOpen(false);
  }, []);

  const renderSheetBackdrop = useCallback(
    (props: BottomSheetBackdropProps) => (
      <BottomSheetBackdrop
        {...props}
        appearsOnIndex={0}
        disappearsOnIndex={-1}
        opacity={0.35}
        pressBehavior="close"
      />
    ),
    [],
  );

  const handleSheetDismiss = useCallback(() => {
    importSheetRef.current?.dismiss();
  }, []);

  // BottomSheetModal's own background defaults to white regardless of theme —
  // it must be themed explicitly (memoized so the modal's memo holds).
  const sheetBackgroundStyle = useMemo(
    () => ({ backgroundColor: theme.backgroundDefault }),
    [theme.backgroundDefault],
  );

  const handleNavigateUrlImport = useCallback(() => {
    navigation.navigate("RecipeImport", { returnToMealPlan });
  }, [navigation, returnToMealPlan]);

  const handlePhotoImport = useCallback(
    (uri: string) => {
      navigation.navigate("RecipePhotoImport", {
        photoUri: uri,
        returnToMealPlan,
      });
    },
    [navigation, returnToMealPlan],
  );

  const handleTextImport = useCallback(
    (text: string) => {
      navigation.navigate("RecipeTextImport", {
        pastedText: text,
        returnToMealPlan,
      });
    },
    [navigation, returnToMealPlan],
  );

  const importSheetChildren = useMemo(
    () => (
      <ImportRecipeSheetContent
        mealType={null}
        onDismiss={handleSheetDismiss}
        onNavigateUrlImport={handleNavigateUrlImport}
        onPhotoImport={handlePhotoImport}
        onTextImport={handleTextImport}
      />
    ),
    [
      handleSheetDismiss,
      handleNavigateUrlImport,
      handlePhotoImport,
      handleTextImport,
    ],
  );

  const handleCardPress = (id: string) => {
    switch (id) {
      case "write":
        navigation.navigate("RecipeCreate", { returnToMealPlan });
        break;
      case "ai":
        navigation.navigate("RecipeAIGenerate", { returnToMealPlan });
        break;
      case "import":
        importSheetRef.current?.present();
        setIsImportSheetOpen(true);
        break;
      case "browse":
        navigation.navigate("RecipeBrowser", {});
        break;
    }
  };

  const sheetWidthStyle = useSheetWidthStyle();

  return (
    <>
      <ScrollView
        testID="recipe-entry-hub-scroll"
        style={[styles.container, { backgroundColor: theme.backgroundRoot }]}
        contentContainerStyle={[
          styles.content,
          {
            paddingTop: headerHeight + Spacing.lg,
            paddingBottom: bottomBudget + Spacing.xl,
          },
        ]}
        showsVerticalScrollIndicator={false}
        // Android TalkBack background focus trap while the import sheet is
        // open — see docs/solutions/conventions/
        // in-screen-overlay-needs-android-focus-trap-2026-06-22.md. iOS is
        // already trapped separately via accessibilityViewIsModal on the
        // sheet's own content root, so no accessibilityElementsHidden here.
        importantForAccessibility={
          isImportSheetOpen ? "no-hide-descendants" : "auto"
        }
      >
        <Text style={[styles.subtitle, { color: theme.textSecondary }]}>
          How would you like to start?
        </Text>
        {CARDS.map((card) => (
          <ActionCard
            key={card.id}
            card={card}
            onPress={() => handleCardPress(card.id)}
          />
        ))}
      </ScrollView>
      <BottomSheetModal
        ref={importSheetRef}
        style={sheetWidthStyle}
        snapPoints={IMPORT_RECIPE_SNAP_POINTS}
        enableDynamicSizing={false}
        backdropComponent={renderSheetBackdrop}
        backgroundStyle={sheetBackgroundStyle}
        handleIndicatorStyle={SHEET_HANDLE_HIDDEN}
        onChange={handleSheetChange}
        onAnimate={handleSheetAnimate}
        onDismiss={handleImportSheetClosed}
        // @gorhom/bottom-sheet defaults accessible=true + accessibilityLabel
        // "Bottom Sheet" on the DraggableView that WRAPS these children. On
        // new-arch Fabric that makes the wrapper an accessibility LEAF
        // (isAccessibilityElement=YES), so VoiceOver — and Maestro's iOS driver —
        // see one opaque "Bottom Sheet" element and the title/message/buttons
        // (incl. their testIDs) become unreachable. accessible={false} keeps the
        // children individually exposed. MUST be `false`, not `null`: gorhom does
        // `_providedAccessible ?? undefined`, so null re-defaults to true.
        // See docs/solutions/logic-errors/gorhom-bottomsheetmodal-collapses-a11y-subtree-on-ios-2026-09-05.md.
        accessible={false}
      >
        {importSheetChildren}
      </BottomSheetModal>
    </>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  content: {
    paddingHorizontal: Spacing.lg,
    gap: Spacing.sm,
  },
  subtitle: {
    fontSize: 13,
    fontFamily: FontFamily.regular,
    textAlign: "center",
    marginBottom: Spacing.md,
  },
  card: {
    flexDirection: "row",
    alignItems: "center",
    padding: Spacing.md,
    borderRadius: BorderRadius.card,
    gap: Spacing.md,
  },
  iconContainer: {
    width: 42,
    height: 42,
    borderRadius: BorderRadius.sm,
    alignItems: "center",
    justifyContent: "center",
  },
  cardContent: {
    flex: 1,
  },
  cardTitle: {
    fontSize: 14,
    fontFamily: FontFamily.semiBold,
    marginBottom: 2,
  },
  cardDescription: {
    fontSize: 11,
    fontFamily: FontFamily.regular,
  },
});
