/**
 * Dev-only Kit Gallery (Coach v2, Phase 1). Every kit part in every state,
 * plus the named springs and haptics, so they can be judged on a real phone.
 * Reached from Settings in development builds only.
 */
import React, { useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
} from "react-native-reanimated";

import { ThemedText } from "@/components/ThemedText";
import { useTheme } from "@/hooks/useTheme";
import { useHeaderContentInset } from "@/hooks/useHeaderContentInset";
import { useBottomBudget } from "@/hooks/useBottomBudget";
import { BorderRadius, Spacing } from "@/constants/theme";
import type { KitHaptic, KitSpringName } from "@/constants/kit-motion";
import {
  Chip,
  KitText,
  MacroBar,
  Ring,
  Row,
  Section,
  Stack,
  Stat,
  kitAnimate,
  useKitHaptics,
  useKitMotion,
} from "@/components/kit";

const SPRINGS: KitSpringName[] = ["snappy", "settle", "morph", "celebrate"];
const HAPTICS: KitHaptic[] = [
  "tap",
  "detent",
  "confirm",
  "success",
  "warning",
  "error",
];

function GalleryButton({
  label,
  onPress,
}: {
  label: string;
  onPress: () => void;
}) {
  const { theme } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={[styles.button, { backgroundColor: theme.backgroundTertiary }]}
    >
      <ThemedText type="small">{label}</ThemedText>
    </Pressable>
  );
}

function MotionLab() {
  const { theme } = useTheme();
  const { reducedMotion } = useKitMotion();
  const haptic = useKitHaptics();
  const x = useSharedValue(0);
  const [atEnd, setAtEnd] = useState(false);

  const run = (name: KitSpringName) => {
    const target = atEnd ? 0 : 1;
    setAtEnd(!atEnd);
    x.set(kitAnimate(target, name, reducedMotion));
  };

  const dotStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: x.get() * 220 }],
  }));

  return (
    <Section title="Motion and haptics">
      <KitText variant="secondary">
        {reducedMotion
          ? "Reduce Motion is on: springs jump and haptics are off."
          : "Tap a spring to move the dot. Tap a haptic to feel it."}
      </KitText>
      <View style={[styles.track, { backgroundColor: theme.surface }]}>
        <Animated.View
          style={[styles.dot, { backgroundColor: theme.link }, dotStyle]}
        />
      </View>
      <Row wrap>
        {SPRINGS.map((s) => (
          <GalleryButton key={s} label={s} onPress={() => run(s)} />
        ))}
      </Row>
      <Row wrap>
        {HAPTICS.map((h) => (
          <GalleryButton key={h} label={h} onPress={() => haptic(h)} />
        ))}
      </Row>
    </Section>
  );
}

export default function KitGalleryScreen() {
  const { theme } = useTheme();
  const headerInset = useHeaderContentInset(Spacing.lg);
  const bottom = useBottomBudget();
  const [picked, setPicked] = useState("Lightly");

  return (
    <ScrollView
      style={{ backgroundColor: theme.backgroundRoot }}
      contentContainerStyle={[
        styles.content,
        { paddingTop: headerInset, paddingBottom: bottom },
      ]}
    >
      <Section title="Text">
        <KitText variant="title">Mango spinach smoothie</KitText>
        <KitText>Thick, bright and about 290 kcal.</KitText>
        <KitText variant="secondary">5 min · serves 1</KitText>
        <KitText variant="caption">Estimated from your photo</KitText>
      </Section>

      <Section title="Stats">
        <Stat
          label="Estimate"
          value={650}
          unit="kcal"
          spokenUnit="calories"
          size="lg"
          accent="calories"
        />
        <Row>
          <Stat
            tile
            label="Protein"
            value={38}
            unit="g"
            spokenUnit="grams"
            accent="protein"
          />
          <Stat
            tile
            label="Carbs"
            value={72}
            unit="g"
            spokenUnit="grams"
            accent="carbs"
          />
          <Stat
            tile
            label="Fat"
            value={21}
            unit="g"
            spokenUnit="grams"
            accent="fat"
          />
        </Row>
        <Stat label="Missing value" value={Number.NaN} unit="kcal" />
      </Section>

      <Section title="Rings">
        <Row spread>
          <Ring
            label="Calories"
            value={1350}
            goal={2000}
            unit="kcal"
            spokenUnit="calories"
          />
          <Ring
            label="At goal"
            value={2000}
            goal={2000}
            unit="kcal"
            spokenUnit="calories"
          />
          <Ring
            label="Over"
            value={2300}
            goal={2000}
            unit="kcal"
            spokenUnit="calories"
          />
        </Row>
        <Ring
          label="No goal set"
          value={500}
          goal={0}
          unit="g"
          spokenUnit="grams"
          size={72}
        />
      </Section>

      <Section title="Macro bar">
        <MacroBar protein={38} carbs={72} fat={21} />
        <MacroBar protein={0} carbs={0} fat={0} />
      </Section>

      <Section title="Chips">
        <KitText variant="secondary">Cooked in oil?</KitText>
        <View
          accessibilityRole="radiogroup"
          accessibilityLabel="Cooked in oil?"
        >
          <Row wrap>
            {["No oil", "Lightly", "A lot"].map((c) => (
              <Chip
                key={c}
                label={c}
                selected={picked === c}
                onPress={() => setPicked(c)}
                accessibilityRole="radio"
              />
            ))}
          </Row>
        </View>
        <Row wrap>
          <Chip label="Disabled" onPress={() => {}} disabled />
          <Chip label="Filled" variant="filled" onPress={() => {}} />
        </Row>
      </Section>

      <MotionLab />

      <Section title="Put together: a meal estimate">
        <Stack gap="md">
          <Row spread>
            <KitText variant="secondary">Chicken wrap and fries</KitText>
            <KitText variant="caption">likely 550 to 800</KitText>
          </Row>
          <Stat
            label="Estimate"
            value={650}
            unit="kcal"
            spokenUnit="calories"
            size="lg"
            accent="calories"
          />
          <MacroBar protein={38} carbs={72} fat={21} />
        </Stack>
      </Section>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: Spacing.lg, gap: Spacing.lg },
  button: {
    minHeight: 44,
    paddingHorizontal: Spacing.md,
    justifyContent: "center",
    borderRadius: BorderRadius.chip,
  },
  track: { height: 44, borderRadius: 22, justifyContent: "center", padding: 6 },
  dot: { width: 32, height: 32, borderRadius: 16 },
});
