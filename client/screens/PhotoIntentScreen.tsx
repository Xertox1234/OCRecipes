import React, { useMemo, useState } from "react";
import { StyleSheet, View, Image, ScrollView } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useHeaderHeight } from "@react-navigation/elements";
import { useNavigation, useRoute, RouteProp } from "@react-navigation/native";
import { Feather } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import Animated, { FadeInUp } from "react-native-reanimated";

import { Card } from "@/components/Card";
import { UpgradeModal } from "@/components/UpgradeModal";
import { ScanFlowStepIndicator } from "@/components/ScanFlowStepIndicator";
import { ThemedText } from "@/components/ThemedText";
import { ThemedView } from "@/components/ThemedView";
import { useTheme } from "@/hooks/useTheme";
import { useHaptics } from "@/hooks/useHaptics";
import { useAccessibility } from "@/hooks/useAccessibility";
import { usePremiumContext } from "@/context/PremiumContext";
import {
  Spacing,
  BorderRadius,
  withOpacity,
  FontFamily,
} from "@/constants/theme";
import type { RootStackParamList } from "@/navigation/RootStackNavigator";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import type { PhotoIntent } from "@shared/constants/preparation";
import {
  isIntentOptionLocked,
  getPhotoIntentDestination,
} from "./photo-intent-utils";

type PhotoIntentScreenNavigationProp = NativeStackNavigationProp<
  RootStackParamList,
  "PhotoIntent"
>;

interface IntentOption {
  intent: PhotoIntent | "cook";
  label: string;
  description: string;
  icon: keyof typeof Feather.glyphMap;
  isPrimary?: boolean;
  requiresPremium?: boolean;
}

const INTENT_OPTIONS: IntentOption[] = [
  {
    intent: "log",
    label: "Log this meal",
    description: "Identify foods, get nutrition info, and save to your log",
    icon: "check-circle",
    isPrimary: true,
  },
  {
    intent: "calories",
    label: "Quick calorie check",
    description: "See nutrition info without logging",
    icon: "bar-chart-2",
  },
  {
    intent: "recipe",
    label: "Find recipes",
    description: "Identify ingredients and generate recipes",
    icon: "book-open",
    requiresPremium: true,
  },
  {
    intent: "identify",
    label: "Just identify",
    description: "See what foods are in the photo",
    icon: "search",
  },
  {
    intent: "menu",
    label: "Scan restaurant menu",
    description: "Analyze a menu photo for nutrition info",
    icon: "list",
    requiresPremium: true,
  },
  {
    intent: "label",
    label: "Scan nutrition label",
    description: "Extract values from a nutrition facts label",
    icon: "file-text",
  },
  {
    intent: "cook",
    label: "Cook & Track",
    description: "Photograph ingredients, get nutrition, log or make a recipe",
    icon: "thermometer",
    requiresPremium: true,
  },
];

export default function PhotoIntentScreen() {
  const insets = useSafeAreaInsets();
  const headerHeight = useHeaderHeight();
  const { theme } = useTheme();
  const haptics = useHaptics();
  const { reducedMotion } = useAccessibility();
  const navigation = useNavigation<PhotoIntentScreenNavigationProp>();
  const route = useRoute<RouteProp<RootStackParamList, "PhotoIntent">>();
  const { features, canGenerateRecipe } = usePremiumContext();

  // Params are declared `| undefined` in RootStackParamList — the Home
  // "scan-menu" action navigates here with no params at all.
  const { imageUri } = route.params ?? {};

  const headerPaddingStyle = useMemo(
    () => ({ paddingTop: headerHeight }),
    [headerHeight],
  );

  const [showUpgrade, setShowUpgrade] = useState(false);

  const isRecipeAvailable = features.recipeGeneration && canGenerateRecipe;

  // Single source of truth for the lock — used by both the badge rendering
  // and the tap handler so a locked affordance also gates the interaction.
  // Logic lives in ./photo-intent-utils (pure + unit-tested).
  const isOptionLocked = (option: IntentOption) =>
    isIntentOptionLocked(option, features, isRecipeAvailable);

  const handleSelectIntent = (option: IntentOption) => {
    haptics.impact(Haptics.ImpactFeedbackStyle.Light);
    // Locked premium intents open the upgrade flow instead of uploading a
    // photo that the server-side premium gate would reject with a raw error.
    if (isOptionLocked(option)) {
      setShowUpgrade(true);
      return;
    }
    // No photo yet: the user captures one via Scan, which carries the choice
    // through capture (see getPhotoIntentDestination).
    const dest = getPhotoIntentDestination(option.intent, imageUri);
    switch (dest.screen) {
      case "Scan":
        navigation.navigate("Scan", dest.params);
        break;
      case "CookSessionCapture":
        navigation.navigate("CookSessionCapture", dest.params);
        break;
      case "LabelAnalysis":
        navigation.navigate("LabelAnalysis", dest.params);
        break;
      case "MenuScanResult":
        navigation.navigate("MenuScanResult", dest.params);
        break;
      case "PhotoAnalysis":
        navigation.navigate("PhotoAnalysis", dest.params);
        break;
    }
  };

  return (
    <ThemedView style={styles.container} accessibilityViewIsModal>
      <View style={headerPaddingStyle}>
        {/* Step 2 of 3 only means something once a photo has been captured;
            the Home "Scan Menu" action arrives here with none. */}
        {imageUri ? (
          <ScanFlowStepIndicator currentStep={2} totalSteps={3} />
        ) : null}
      </View>
      {/* ScrollView: 7 options + thumbnail overflow short screens (QA #84) */}
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[
          styles.content,
          {
            paddingTop: Spacing.lg,
            paddingBottom: insets.bottom + Spacing.xl,
          },
        ]}
        showsVerticalScrollIndicator={false}
      >
        {/* Photo Thumbnail */}
        {imageUri && (
          <View style={styles.thumbnailContainer}>
            <Image
              source={{ uri: imageUri }}
              style={styles.thumbnail}
              resizeMode="cover"
              // Decorative: the user just took this photo.
              accessible={false}
              importantForAccessibility="no"
            />
          </View>
        )}

        {/* Intent Options */}
        <View style={styles.optionsContainer}>
          {INTENT_OPTIONS.map((option, index) => {
            const isLocked = isOptionLocked(option);

            return (
              <Animated.View
                key={option.intent}
                entering={
                  reducedMotion
                    ? undefined
                    : FadeInUp.delay(index * 80).duration(350)
                }
              >
                <Card
                  elevation={option.isPrimary ? 2 : 1}
                  onPress={() => handleSelectIntent(option)}
                  accessibilityLabel={
                    isLocked ? `${option.label}, premium feature` : option.label
                  }
                  accessibilityHint={
                    isLocked ? "Opens the upgrade screen" : option.description
                  }
                  style={[
                    styles.intentCard,
                    option.isPrimary && {
                      borderColor: theme.link,
                      borderWidth: 2,
                    },
                  ]}
                >
                  <View style={styles.intentCardContent}>
                    <View
                      style={[
                        styles.iconContainer,
                        {
                          backgroundColor: option.isPrimary
                            ? withOpacity(theme.link, 0.14)
                            : withOpacity(theme.link, 0.08),
                        },
                      ]}
                    >
                      <Feather
                        name={option.icon}
                        size={22}
                        color={isLocked ? theme.textSecondary : theme.link}
                      />
                    </View>
                    <View style={styles.intentTextContainer}>
                      <ThemedText
                        type="body"
                        style={{
                          fontFamily: FontFamily.semiBold,
                          color: isLocked ? theme.textSecondary : theme.text,
                        }}
                      >
                        {option.label}
                      </ThemedText>
                      <ThemedText
                        type="small"
                        style={{ color: theme.textSecondary }}
                      >
                        {option.description}
                      </ThemedText>
                    </View>
                    {isLocked && (
                      <View
                        style={[
                          styles.lockBadge,
                          {
                            backgroundColor: withOpacity(theme.warning, 0.15),
                          },
                        ]}
                      >
                        <Feather name="lock" size={14} color={theme.warning} />
                      </View>
                    )}
                  </View>
                </Card>
              </Animated.View>
            );
          })}
        </View>
      </ScrollView>
      <UpgradeModal
        visible={showUpgrade}
        onClose={() => setShowUpgrade(false)}
      />
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  scroll: {
    flex: 1,
  },
  content: {
    paddingHorizontal: Spacing.lg,
  },
  thumbnailContainer: {
    alignItems: "center",
    marginBottom: Spacing.xl,
  },
  thumbnail: {
    width: 120,
    height: 120,
    borderRadius: BorderRadius.lg,
  },
  optionsContainer: {
    gap: Spacing.md,
  },
  intentCard: {
    padding: 0,
  },
  intentCardContent: {
    flexDirection: "row",
    alignItems: "center",
    padding: Spacing.lg,
    gap: Spacing.md,
  },
  iconContainer: {
    width: 48,
    height: 48,
    borderRadius: BorderRadius.xs,
    justifyContent: "center",
    alignItems: "center",
  },
  intentTextContainer: {
    flex: 1,
    gap: 2,
  },
  lockBadge: {
    paddingHorizontal: Spacing.sm,
    paddingVertical: Spacing.xs,
    borderRadius: BorderRadius.xs,
  },
});
