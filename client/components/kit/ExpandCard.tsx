import React, { useEffect, useRef, useState } from "react";
import {
  Pressable,
  StyleSheet,
  useWindowDimensions,
  View,
  type ViewInstance,
} from "react-native";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
} from "react-native-reanimated";
import { Feather } from "@expo/vector-icons";

import { SkeletonBox, SkeletonProvider } from "@/components/SkeletonLoader";
import { ThemedText } from "@/components/ThemedText";
import { FontFamily, Spacing } from "@/constants/theme";
import { useTheme } from "@/hooks/useTheme";
import { focusForScreenReader } from "@/lib/a11y-focus";
import { stackCardRow } from "./display-utils";
import { nextOpen, savesAreSeen, type OpenAction } from "./expand-card-utils";
import { expandTransitions, kitAnimate, useKitMotion } from "./motion";
import { useKitHaptics } from "./useKitHaptics";

export interface ExpandCardPart {
  id: string;
  title: string;
  count?: string;
  /** Its rows, in a fragment, so each can land on its own. */
  content: React.ReactNode;
  state?: "ready" | "loading" | "failed";
  onRetry?: () => void;
}

interface ExpandCardProps {
  title: string;
  detail?: string;
  /** 60 round. */
  picture?: React.ReactNode;
  parts: ExpandCardPart[];
  /** Under the outline, whether the card is open or not. */
  actions?: React.ReactNode;
  /** For a card that saves: parts that must have been open before `actions` show. */
  needsSeen?: string[];
  startsOpenAt?: string;
  /** The card changed size, so the chat can keep it in view. */
  onOpenChange?: () => void;
}

const NONE: string[] = [];

/** A card that arrives as one row and opens one part at a time. */
export function ExpandCard({
  title,
  detail,
  picture,
  parts,
  actions,
  needsSeen = NONE,
  startsOpenAt,
  onOpenChange,
}: ExpandCardProps) {
  const { theme } = useTheme();
  const haptic = useKitHaptics();
  const { reducedMotion } = useKitMotion();
  const stacked = stackCardRow(useWindowDimensions().fontScale);
  const [open, setOpen] = useState({
    rowOpen: startsOpenAt !== undefined,
    partId: startsOpenAt ?? null,
  });
  // Nothing moves until the first press: a card that starts open is just there.
  const [touched, setTouched] = useState(false);
  const [seen, setSeen] = useState<ReadonlySet<string>>(new Set<string>());

  // A part still loading, or one that failed, has shown nothing yet.
  const shown = parts.find((p) => p.id === open.partId);
  if (shown && (shown.state ?? "ready") === "ready" && !seen.has(shown.id)) {
    setSeen(new Set(seen).add(shown.id));
  }

  const press = (action: OpenAction) => {
    haptic("tap");
    setTouched(true);
    setOpen(nextOpen(open, action));
    onOpenChange?.();
  };

  const motion = expandTransitions(reducedMotion || !touched);
  return (
    <Animated.View layout={motion.layout} style={styles.wrap}>
      <Animated.View
        layout={motion.layout}
        style={[styles.outline, { borderColor: theme.border }]}
      >
        <Pressable
          onPress={() => press({ type: "row" })}
          accessibilityRole="button"
          accessibilityLabel={[title, detail].filter(Boolean).join(", ")}
          accessibilityState={{ expanded: open.rowOpen }}
          style={({ pressed }) => [
            styles.row,
            pressed && { backgroundColor: theme.backgroundSecondary },
          ]}
        >
          <View style={[styles.lead, stacked && styles.stacked]}>
            {picture}
            <View style={!stacked && styles.share}>
              <ThemedText numberOfLines={2} style={styles.title}>
                {title}
              </ThemedText>
              {detail ? (
                <ThemedText type="small" style={{ color: theme.textSecondary }}>
                  {detail}
                </ThemedText>
              ) : null}
            </View>
          </View>
          <Arrow open={open.rowOpen} />
        </Pressable>
        {open.rowOpen
          ? parts.map((part, i) => (
              <Animated.View
                key={part.id}
                layout={motion.layout}
                entering={motion.row(i)}
              >
                <Part
                  part={part}
                  open={open.partId === part.id}
                  animate={touched}
                  onPress={() => press({ type: "part", id: part.id })}
                />
              </Animated.View>
            ))
          : null}
      </Animated.View>
      {actions && savesAreSeen(needsSeen, seen) ? (
        <Animated.View layout={motion.layout} entering={motion.row(0)}>
          {actions}
        </Animated.View>
      ) : null}
    </Animated.View>
  );
}

interface PartProps {
  part: ExpandCardPart;
  open: boolean;
  animate: boolean;
  onPress: () => void;
}

function Part({ part, open, animate, onPress }: PartProps) {
  const { theme } = useTheme();
  const { reducedMotion } = useKitMotion();
  const motion = expandTransitions(reducedMotion || !animate);
  const heading = useRef<ViewInstance>(null);
  const inside = useRef<ViewInstance>(null);
  /** Only a press on this heading moves the screen reader. */
  const pressed = useRef(false);

  useEffect(() => {
    if (!pressed.current) return;
    pressed.current = false;
    focusForScreenReader(open ? inside : heading);
  }, [open]);

  return (
    <View style={{ borderTopColor: theme.border, borderTopWidth: 1 }}>
      <Pressable
        ref={heading}
        onPress={() => {
          pressed.current = true;
          onPress();
        }}
        accessibilityRole="button"
        accessibilityLabel={[part.title, part.count].filter(Boolean).join(", ")}
        accessibilityState={{ expanded: open }}
        style={({ pressed: down }) => [
          styles.heading,
          down && { backgroundColor: theme.backgroundSecondary },
        ]}
      >
        <ThemedText type="small" style={[styles.share, styles.partTitle]}>
          {part.title}
        </ThemedText>
        {part.count ? (
          <ThemedText type="small" style={{ color: theme.textSecondary }}>
            {part.count}
          </ThemedText>
        ) : null}
        <Arrow open={open} />
      </Pressable>
      {open ? (
        <View ref={inside} collapsable={false} style={styles.content}>
          {part.state === "loading" ? (
            <View
              accessible
              accessibilityLabel={`Loading ${part.title}`}
              accessibilityState={{ busy: true }}
              style={styles.loading}
            >
              <SkeletonProvider>
                <SkeletonBox width="100%" height={12} />
                <SkeletonBox width="100%" height={12} />
                <SkeletonBox width="70%" height={12} />
              </SkeletonProvider>
            </View>
          ) : part.state === "failed" ? (
            <Pressable
              onPress={part.onRetry}
              accessibilityRole="button"
              accessibilityLabel="This didn't load. Try again"
              style={styles.failed}
            >
              <ThemedText type="small">
                {"This didn't load. "}
                <ThemedText type="small" style={styles.retry}>
                  Try again
                </ThemedText>
              </ThemedText>
            </Pressable>
          ) : (
            rowsOf(part.content).map((row, i) => (
              <Animated.View key={i} entering={motion.row(i)}>
                {row}
              </Animated.View>
            ))
          )}
        </View>
      ) : null}
    </View>
  );
}

/** The rows of a part: what its fragment holds, or the one thing it is. */
function rowsOf(content: React.ReactNode): React.ReactNode[] {
  const inner =
    React.isValidElement<{ children?: React.ReactNode }>(content) &&
    content.type === React.Fragment
      ? content.props.children
      : content;
  return React.Children.toArray(inner);
}

/** Points down, and turns up while open. */
function Arrow({ open }: { open: boolean }) {
  const { theme } = useTheme();
  const { reducedMotion } = useKitMotion();
  const turn = useSharedValue(open ? 1 : 0);
  useEffect(() => {
    turn.set(kitAnimate(open ? 1 : 0, "snappy", reducedMotion));
  }, [open, reducedMotion, turn]);
  const style = useAnimatedStyle(() => ({
    transform: [{ rotate: `${turn.get() * 180}deg` }],
  }));
  return (
    <Animated.View style={style}>
      <Feather name="chevron-down" size={20} color={theme.textSecondary} />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: Spacing.sm },
  outline: { borderWidth: 1, borderRadius: 16, overflow: "hidden" },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.md,
    padding: Spacing.md,
    minHeight: 44,
  },
  lead: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.md,
  },
  stacked: { flexDirection: "column", alignItems: "flex-start" },
  share: { flex: 1 },
  title: { fontSize: 16, fontFamily: FontFamily.semiBold },
  heading: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
    paddingHorizontal: Spacing.md,
    minHeight: 48,
  },
  partTitle: { fontFamily: FontFamily.semiBold },
  content: { paddingHorizontal: Spacing.md, paddingBottom: Spacing.md },
  loading: { gap: Spacing.sm, paddingVertical: Spacing.sm },
  failed: { minHeight: 44, justifyContent: "center" },
  retry: { fontFamily: FontFamily.semiBold, textDecorationLine: "underline" },
});
