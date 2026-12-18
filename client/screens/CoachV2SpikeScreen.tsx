/**
 * Dev-only phone test for the new Coach chat (build plan spikes). Throwaway:
 * it answers two questions on a real phone and is then deleted.
 *
 *  1. List speed: a 5,000-row chat history (bubbles, sand cards, receipts,
 *     day dividers) rendered by FlashList v2 or LegendList, with a live
 *     frame readout while you fling.
 *  2. Morph: a smoothie preview card that grows into the full recipe view
 *     (measure the card, then animate a clip from its rect to the screen),
 *     with drag-down to close. Reduce Motion swaps it for a cross-fade.
 *
 * Reached from Settings in dev builds, or with EXPO_PUBLIC_COACH_V2_SPIKE=1.
 * Measure with `--no-dev --minify`: dev-mode numbers mean little.
 */
import React, { memo, useCallback, useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Feather } from "@expo/vector-icons";
import { useNavigation } from "@react-navigation/native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { FlashList, type FlashListRef } from "@shopify/flash-list";
import { LegendList, type LegendListRef } from "@legendapp/list/react-native";
import Animated, {
  measure,
  useAnimatedRef,
  useAnimatedStyle,
  useFrameCallback,
  useSharedValue,
  withSpring,
  withTiming,
  interpolate,
  Extrapolation,
  type SharedValue,
} from "react-native-reanimated";
import { scheduleOnRN, scheduleOnUI } from "react-native-worklets";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import * as Haptics from "expo-haptics";

import { ThemedText } from "@/components/ThemedText";
import { useTheme } from "@/hooks/useTheme";
import { useHaptics } from "@/hooks/useHaptics";
import { useAccessibility } from "@/hooks/useAccessibility";
import { BorderRadius, Spacing } from "@/constants/theme";
import {
  EMPTY_FRAME_STATS,
  addFrame,
  lerpRect,
  seedChatRows,
  snapRefreshRate,
  summarizeFrames,
  type FrameStats,
  type FrameSummary,
  type MorphRect,
  type SpikeRow,
} from "./coach-v2-spike-utils";

type Mode = "flash" | "legend" | "morph";
type Theme = ReturnType<typeof useTheme>["theme"];

const ROW_COUNT = 5000;

/* ------------------------------------------------------------------ */
/* Frame meter: counts UI-thread frames only while `recording` is on.  */
/* ------------------------------------------------------------------ */

function useFrameMeter() {
  const recording = useSharedValue(false);
  const wasRecording = useSharedValue(false);
  const minFrameMs = useSharedValue(1000);
  const stats = useSharedValue<FrameStats>(EMPTY_FRAME_STATS);
  const [summary, setSummary] = useState<FrameSummary | null>(null);
  const [hz, setHz] = useState(60);

  useFrameCallback((info) => {
    const delta = info.timeSincePreviousFrame;
    if (!recording.get() || delta === null) {
      wasRecording.set(false);
      return;
    }
    // The first frame after a pause measures the pause, not a frame.
    if (!wasRecording.get()) {
      wasRecording.set(true);
      return;
    }
    // The fastest frame seen is the panel's real rate (Samsung panels
    // idle at 60 Hz and jump to 120 Hz while you touch them).
    minFrameMs.set(Math.min(minFrameMs.get(), Math.max(delta, 6)));
    const budget = 1000 / snapRefreshRate(minFrameMs.get());
    stats.set(addFrame(stats.get(), delta, budget));
  });

  useEffect(() => {
    const id = setInterval(() => {
      setSummary(summarizeFrames(stats.get()));
      setHz(snapRefreshRate(minFrameMs.get()));
    }, 500);
    return () => clearInterval(id);
  }, [stats, minFrameMs]);

  const reset = useCallback(() => {
    stats.set(EMPTY_FRAME_STATS);
    setSummary(null);
  }, [stats]);

  return { recording, summary, hz, reset };
}

/** JS-thread frame rate: a busy JS thread is what leaves blank rows. */
function useJsFps() {
  const [fps, setFps] = useState(0);
  useEffect(() => {
    let frames = 0;
    let raf = 0;
    const tick = () => {
      frames += 1;
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    const id = setInterval(() => {
      setFps(frames * 2);
      frames = 0;
    }, 500);
    return () => {
      cancelAnimationFrame(raf);
      clearInterval(id);
    };
  }, []);
  return fps;
}

/* ------------------------------------------------------------------ */
/* Chat rows in today's look                                           */
/* ------------------------------------------------------------------ */

function dayLabel(day: number): string {
  if (day === 0) return "Today";
  if (day === 1) return "Yesterday";
  return `${day} days ago`;
}

const ChatRow = memo(function ChatRow({
  row,
  theme,
}: {
  row: SpikeRow;
  theme: Theme;
}) {
  switch (row.kind) {
    case "day":
      return (
        <View style={styles.dayWrap}>
          <View
            style={[
              styles.dayPill,
              { backgroundColor: theme.backgroundSecondary },
            ]}
          >
            <ThemedText type="caption" style={{ color: theme.textSecondary }}>
              {dayLabel(row.day)}
            </ThemedText>
          </View>
        </View>
      );
    case "user":
      return (
        <View style={styles.userWrap}>
          <View
            style={[
              styles.userBubble,
              { backgroundColor: theme.backgroundTertiary },
            ]}
          >
            <ThemedText type="body">{row.text}</ThemedText>
          </View>
        </View>
      );
    case "coach":
      return (
        <View style={styles.coachWrap}>
          <ThemedText type="body">{row.text}</ThemedText>
        </View>
      );
    case "receipt":
      return (
        <View style={styles.receipt}>
          <Feather name="check-circle" size={14} color={theme.success} />
          <ThemedText
            type="small"
            numberOfLines={1}
            style={[styles.receiptText, { color: theme.textSecondary }]}
          >
            Logged · {row.text} · {row.kcal} kcal
          </ThemedText>
          <ThemedText type="small" style={{ color: theme.link }}>
            Undo
          </ThemedText>
        </View>
      );
    case "card": {
      const kcal = row.kcal ?? 0;
      return (
        <View
          style={[styles.card, { backgroundColor: theme.backgroundSecondary }]}
        >
          <ThemedText type="small" style={{ color: theme.textSecondary }}>
            Meal estimate · {row.text}
          </ThemedText>
          <ThemedText type="h3">~{kcal} kcal</ThemedText>
          <View style={styles.tiles}>
            {(
              [
                ["Protein", Math.round(kcal * 0.075), theme.proteinAccent],
                ["Carbs", Math.round(kcal * 0.11), theme.carbsAccent],
                ["Fat", Math.round(kcal * 0.035), theme.fatAccent],
              ] as const
            ).map(([label, grams, color]) => (
              <View
                key={label}
                style={[styles.tile, { backgroundColor: theme.surface }]}
              >
                <ThemedText type="caption" style={{ color }}>
                  {label}
                </ThemedText>
                <ThemedText type="body">{grams} g</ThemedText>
              </View>
            ))}
          </View>
          <View style={styles.chips}>
            {["Just curious", "Log it"].map((c) => (
              <View
                key={c}
                style={[styles.chip, { borderColor: theme.border }]}
              >
                <ThemedText type="small">{c}</ThemedText>
              </View>
            ))}
          </View>
        </View>
      );
    }
  }
});

/* ------------------------------------------------------------------ */
/* List test                                                           */
/* ------------------------------------------------------------------ */

function ListTest({
  which,
  recording,
  theme,
}: {
  which: "flash" | "legend";
  recording: SharedValue<boolean>;
  theme: Theme;
}) {
  const [rows, setRows] = useState(() => seedChatRows(ROW_COUNT));
  const flashRef = useRef<FlashListRef<SpikeRow>>(null);
  const legendRef = useRef<LegendListRef>(null);
  const stopTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const start = useCallback(() => {
    if (stopTimer.current) clearTimeout(stopTimer.current);
    recording.set(true);
  }, [recording]);
  const stopSoon = useCallback(() => {
    if (stopTimer.current) clearTimeout(stopTimer.current);
    stopTimer.current = setTimeout(() => recording.set(false), 250);
  }, [recording]);
  const stop = useCallback(() => {
    if (stopTimer.current) clearTimeout(stopTimer.current);
    recording.set(false);
  }, [recording]);

  const scrollProps = {
    onScrollBeginDrag: start,
    onScrollEndDrag: stopSoon,
    onMomentumScrollBegin: start,
    onMomentumScrollEnd: stop,
  };

  const renderItem = useCallback(
    ({ item }: { item: SpikeRow }) => <ChatRow row={item} theme={theme} />,
    [theme],
  );
  const keyExtractor = useCallback((r: SpikeRow) => r.id, []);
  const getItemType = useCallback((r: SpikeRow) => r.kind, []);

  const jumpTop = () => {
    if (which === "flash") void flashRef.current?.scrollToIndex({ index: 0 });
    else void legendRef.current?.scrollToIndex({ index: 0, animated: false });
  };
  const jumpNow = () => {
    start();
    if (which === "flash") flashRef.current?.scrollToEnd({ animated: true });
    else void legendRef.current?.scrollToEnd({ animated: true });
    setTimeout(stop, 1500);
  };
  const addMessage = () => {
    setRows((prev) => {
      const n = prev.length;
      return [
        ...prev,
        { id: `r${n}`, kind: "user", day: 0, text: "Add a smoothie for 4pm" },
        {
          id: `r${n + 1}`,
          kind: "receipt",
          day: 0,
          text: "Mango smoothie",
          kcal: 290,
        },
      ];
    });
  };

  return (
    <View style={styles.fill}>
      <View style={styles.toolbar}>
        <SmallButton label="Oldest" onPress={jumpTop} theme={theme} />
        <SmallButton label="Back to now" onPress={jumpNow} theme={theme} />
        <SmallButton label="+ Message" onPress={addMessage} theme={theme} />
      </View>
      {which === "flash" ? (
        <FlashList
          ref={flashRef}
          data={rows}
          renderItem={renderItem}
          keyExtractor={keyExtractor}
          getItemType={getItemType}
          initialScrollIndex={rows.length - 1}
          maintainVisibleContentPosition={{
            startRenderingFromBottom: true,
            autoscrollToBottomThreshold: 0.2,
          }}
          contentContainerStyle={styles.listContent}
          {...scrollProps}
        />
      ) : (
        <LegendList
          ref={legendRef}
          data={rows}
          renderItem={renderItem}
          keyExtractor={keyExtractor}
          getItemType={getItemType}
          estimatedItemSize={90}
          recycleItems
          initialScrollAtEnd
          alignItemsAtEnd
          maintainScrollAtEnd
          maintainVisibleContentPosition
          contentContainerStyle={styles.listContent}
          {...scrollProps}
        />
      )}
    </View>
  );
}

/* ------------------------------------------------------------------ */
/* Morph test                                                          */
/* ------------------------------------------------------------------ */

const OPEN_SPRING = { damping: 22, stiffness: 180, mass: 1 };

function MorphTest({
  recording,
  theme,
}: {
  recording: SharedValue<boolean>;
  theme: Theme;
}) {
  const haptics = useHaptics();
  const { reducedMotion } = useAccessibility();
  const [open, setOpen] = useState(false);
  const [slow, setSlow] = useState(false);

  const rootRef = useAnimatedRef<Animated.View>();
  const cardRef = useAnimatedRef<Animated.View>();
  const progress = useSharedValue(0);
  const from = useSharedValue<MorphRect>({
    x: 0,
    y: 0,
    width: 0,
    height: 0,
    radius: 12,
  });
  const to = useSharedValue<MorphRect>({
    x: 0,
    y: 0,
    width: 0,
    height: 0,
    radius: 0,
  });
  const speed = slow ? 5 : 1;

  const closed = useCallback(() => setOpen(false), []);

  const animateTo = useCallback(
    (target: 0 | 1) => {
      "worklet";
      recording.set(true);
      const done = (finished?: boolean) => {
        "worklet";
        if (!finished) return;
        recording.set(false);
        if (target === 0) scheduleOnRN(closed);
      };
      if (reducedMotion) {
        progress.set(withTiming(target, { duration: 200 * speed }, done));
      } else {
        progress.set(
          withSpring(
            target,
            {
              ...OPEN_SPRING,
              stiffness: OPEN_SPRING.stiffness / (speed * speed),
            },
            done,
          ),
        );
      }
    },
    [closed, progress, recording, reducedMotion, speed],
  );

  const openCard = () => {
    haptics.impact(Haptics.ImpactFeedbackStyle.Light);
    setOpen(true);
    scheduleOnUI(() => {
      "worklet";
      const root = measure(rootRef);
      const card = measure(cardRef);
      if (root === null || card === null) return;
      from.set({
        x: card.pageX - root.pageX,
        y: card.pageY - root.pageY,
        width: card.width,
        height: card.height,
        radius: 12,
      });
      to.set({ x: 0, y: 0, width: root.width, height: root.height, radius: 0 });
      animateTo(1);
    });
  };

  const closeCard = () => {
    haptics.selection();
    scheduleOnUI(() => {
      "worklet";
      animateTo(0);
    });
  };

  const pan = usePanGesture({
    onActivate: () => {
      recording.set(true);
    },
    onUpdate: (e) => {
      if (e.translationY > 0) {
        progress.set(Math.max(0, 1 - e.translationY / 700));
      }
    },
    onDeactivate: (e) => {
      const dismiss = e.translationY > 140 || e.velocityY > 900;
      animateTo(dismiss ? 0 : 1);
      if (dismiss) scheduleOnRN(haptics.selection);
    },
  });

  const sourceStyle = useAnimatedStyle(() => ({
    opacity: progress.get() > 0.001 ? 0 : 1,
  }));

  const overlayStyle = useAnimatedStyle(() => {
    if (reducedMotion) {
      const r = to.get();
      return {
        left: r.x,
        top: r.y,
        width: r.width,
        height: r.height,
        borderRadius: 0,
        opacity: progress.get(),
      };
    }
    const r = lerpRect(from.get(), to.get(), progress.get());
    return {
      left: r.x,
      top: r.y,
      width: r.width,
      height: Math.max(r.height, 1),
      borderRadius: Math.max(r.radius, 0),
      opacity: 1,
    };
  });

  // The preview fades out early, the full view fades in late: the clip
  // grows over fixed-size content, so nothing inside re-lays out per frame.
  const previewStyle = useAnimatedStyle(() => ({
    opacity: interpolate(progress.get(), [0, 0.3], [1, 0], Extrapolation.CLAMP),
  }));
  const fullStyle = useAnimatedStyle(() => ({
    opacity: interpolate(
      progress.get(),
      [0.25, 0.75],
      [0, 1],
      Extrapolation.CLAMP,
    ),
    width: to.get().width,
    height: to.get().height,
  }));

  return (
    <Animated.View ref={rootRef} style={styles.fill}>
      <ScrollView contentContainerStyle={styles.listContent}>
        <ChatRow
          row={{ id: "a", kind: "day", day: 0, text: "" }}
          theme={theme}
        />
        <ChatRow
          row={{
            id: "b",
            kind: "user",
            day: 0,
            text: "Smoothie with mango and spinach?",
          }}
          theme={theme}
        />
        <ChatRow
          row={{
            id: "c",
            kind: "coach",
            day: 0,
            text: "Here's a bright one. Tap it to open the full recipe.",
          }}
          theme={theme}
        />
        <Pressable
          onPress={openCard}
          accessibilityRole="button"
          accessibilityLabel="Mango spinach smoothie, 290 calories. Opens the full recipe."
        >
          <Animated.View
            ref={cardRef}
            style={[
              styles.preview,
              { backgroundColor: theme.backgroundSecondary },
              sourceStyle,
            ]}
          >
            <SmoothiePreview theme={theme} />
          </Animated.View>
        </Pressable>
        <View style={styles.toolbar}>
          <SmallButton
            label={slow ? "Slow motion: on" : "Slow motion: off"}
            onPress={() => setSlow((s) => !s)}
            theme={theme}
          />
        </View>
        <ThemedText
          type="caption"
          style={[styles.hint, { color: theme.textSecondary }]}
        >
          {reducedMotion
            ? "Reduce Motion is on, so this is a cross-fade."
            : "Tap the card. Drag the full view down to close it."}
        </ThemedText>
      </ScrollView>

      {open ? (
        <Animated.View
          style={[
            styles.overlay,
            { backgroundColor: theme.backgroundSecondary },
            overlayStyle,
          ]}
        >
          <Animated.View style={[styles.previewInOverlay, previewStyle]}>
            <SmoothiePreview theme={theme} />
          </Animated.View>
          <GestureDetector gesture={pan}>
            <Animated.View
              style={[
                styles.full,
                { backgroundColor: theme.backgroundRoot },
                fullStyle,
              ]}
            >
              <SmoothieFull theme={theme} onClose={closeCard} />
            </Animated.View>
          </GestureDetector>
        </Animated.View>
      ) : null}
    </Animated.View>
  );
}

function SmoothiePreview({ theme }: { theme: Theme }) {
  return (
    <View style={styles.previewRow}>
      <View style={[styles.thumb, { backgroundColor: theme.linkTintSolid }]}>
        <Feather name="droplet" size={28} color={theme.link} />
      </View>
      <View style={styles.fill}>
        <ThemedText type="h4">Mango spinach smoothie</ThemedText>
        <ThemedText type="small" style={{ color: theme.textSecondary }}>
          5 min · 290 kcal · 14 g protein
        </ThemedText>
      </View>
      <Feather name="maximize-2" size={18} color={theme.textSecondary} />
    </View>
  );
}

const INGREDIENTS = [
  "1 cup frozen mango",
  "1 handful baby spinach",
  "½ banana",
  "¾ cup Greek yogurt",
  "½ cup oat milk",
  "Squeeze of lime",
];

function SmoothieFull({
  theme,
  onClose,
}: {
  theme: Theme;
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  const [servings, setServings] = useState(1);
  return (
    <View style={styles.fill}>
      <View
        style={[
          styles.hero,
          { backgroundColor: theme.linkTintSolid, paddingTop: insets.top },
        ]}
      >
        <View
          style={[
            styles.grabber,
            { backgroundColor: theme.border, top: insets.top + Spacing.xs },
          ]}
        />
        <Feather name="droplet" size={72} color={theme.link} />
        <Pressable
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="Close recipe"
          hitSlop={12}
          style={[styles.close, { top: insets.top + Spacing.sm }]}
        >
          <Feather name="x" size={22} color={theme.text} />
        </Pressable>
      </View>
      <View style={styles.fullBody}>
        <ThemedText type="h3">Mango spinach smoothie</ThemedText>
        <View style={styles.chips}>
          {["5 min", "290 kcal", "14 g protein"].map((c) => (
            <View
              key={c}
              style={[
                styles.chip,
                { backgroundColor: theme.backgroundSecondary },
              ]}
            >
              <ThemedText type="small">{c}</ThemedText>
            </View>
          ))}
        </View>
        <View
          style={[
            styles.segment,
            { backgroundColor: theme.backgroundSecondary },
          ]}
        >
          {[1, 2, 4].map((n) => (
            <Pressable
              key={n}
              onPress={() => setServings(n)}
              accessibilityRole="button"
              accessibilityLabel={`${n} ${n === 1 ? "serving" : "servings"}`}
              accessibilityState={{ selected: servings === n }}
              style={[
                styles.segmentItem,
                servings === n && { backgroundColor: theme.surface },
              ]}
            >
              <ThemedText type="small">
                {n} {n === 1 ? "serving" : "servings"}
              </ThemedText>
            </Pressable>
          ))}
        </View>
        <View style={[styles.ingredients, { backgroundColor: theme.surface }]}>
          {INGREDIENTS.map((line) => (
            <ThemedText key={line} type="body">
              {line}
            </ThemedText>
          ))}
        </View>
        <View
          style={[styles.startButton, { backgroundColor: theme.accentSolid }]}
        >
          <ThemedText type="body" style={{ color: theme.buttonText }}>
            Start cooking
          </ThemedText>
        </View>
      </View>
    </View>
  );
}

/* ------------------------------------------------------------------ */
/* Screen                                                              */
/* ------------------------------------------------------------------ */

function SmallButton({
  label,
  onPress,
  theme,
  selected,
}: {
  label: string;
  onPress: () => void;
  theme: Theme;
  selected?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: !!selected }}
      style={[
        styles.smallButton,
        {
          backgroundColor: selected
            ? theme.accentSolid
            : theme.backgroundSecondary,
        },
      ]}
    >
      <ThemedText
        type="small"
        style={{ color: selected ? theme.buttonText : theme.text }}
      >
        {label}
      </ThemedText>
    </Pressable>
  );
}

export default function CoachV2SpikeScreen() {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const navigation = useNavigation();
  const [mode, setMode] = useState<Mode>("flash");
  const meter = useFrameMeter();
  const jsFps = useJsFps();
  const s = meter.summary;

  const choose = (m: Mode) => {
    meter.reset();
    setMode(m);
  };

  return (
    <View
      style={[
        styles.fill,
        { backgroundColor: theme.backgroundRoot, paddingTop: insets.top },
      ]}
    >
      <View style={styles.header}>
        <Pressable
          onPress={() => navigation.goBack()}
          accessibilityRole="button"
          accessibilityLabel="Back"
          hitSlop={12}
        >
          <Feather name="chevron-left" size={26} color={theme.text} />
        </Pressable>
        <ThemedText type="h4">Coach v2 phone test</ThemedText>
      </View>
      <View style={styles.toolbar}>
        <SmallButton
          label="FlashList"
          selected={mode === "flash"}
          onPress={() => choose("flash")}
          theme={theme}
        />
        <SmallButton
          label="LegendList"
          selected={mode === "legend"}
          onPress={() => choose("legend")}
          theme={theme}
        />
        <SmallButton
          label="Morph"
          selected={mode === "morph"}
          onPress={() => choose("morph")}
          theme={theme}
        />
      </View>
      <View
        style={[styles.meter, { backgroundColor: theme.backgroundSecondary }]}
      >
        <ThemedText type="small" style={styles.fill}>
          {s && s.verdict !== "no data"
            ? `UI ${s.fps} fps · ${s.droppedPct}% dropped · worst ${s.worstMs} ms · ${s.verdict}`
            : "Fling the list (or open the card) to measure"}
          {`\nScreen ${meter.hz} Hz · JS ${jsFps} fps`}
        </ThemedText>
        <SmallButton label="Reset" onPress={meter.reset} theme={theme} />
      </View>
      {mode === "morph" ? (
        <MorphTest recording={meter.recording} theme={theme} />
      ) : (
        <ListTest
          key={mode}
          which={mode}
          recording={meter.recording}
          theme={theme}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.sm,
  },
  toolbar: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: Spacing.sm,
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.sm,
  },
  smallButton: {
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    borderRadius: BorderRadius.chip,
    minHeight: 44,
    justifyContent: "center",
  },
  meter: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
    marginHorizontal: Spacing.lg,
    padding: Spacing.md,
    borderRadius: 12,
  },
  listContent: { paddingHorizontal: Spacing.lg, paddingBottom: Spacing["3xl"] },
  dayWrap: { alignItems: "center", paddingVertical: Spacing.md },
  dayPill: {
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.xs,
    borderRadius: BorderRadius.chip,
  },
  userWrap: { alignItems: "flex-end", paddingVertical: Spacing.xs },
  userBubble: {
    maxWidth: "80%",
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    borderRadius: BorderRadius.md,
  },
  coachWrap: { paddingVertical: Spacing.sm, paddingRight: Spacing["2xl"] },
  receipt: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
    paddingVertical: Spacing.sm,
  },
  receiptText: { flex: 1 },
  card: {
    borderRadius: 12,
    padding: Spacing.lg,
    marginVertical: Spacing.sm,
    gap: Spacing.sm,
  },
  tiles: { flexDirection: "row", gap: Spacing.sm },
  tile: { flex: 1, borderRadius: 10, padding: Spacing.sm },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: Spacing.sm },
  chip: {
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "transparent",
    borderRadius: BorderRadius.chip,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.xs,
  },
  preview: {
    borderRadius: 12,
    padding: Spacing.lg,
    marginVertical: Spacing.sm,
  },
  previewRow: { flexDirection: "row", alignItems: "center", gap: Spacing.md },
  thumb: {
    width: 56,
    height: 56,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  hint: { paddingHorizontal: Spacing.lg },
  overlay: { position: "absolute", overflow: "hidden" },
  previewInOverlay: { padding: Spacing.lg },
  full: { position: "absolute", left: 0, top: 0 },
  hero: { height: 300, alignItems: "center", justifyContent: "center" },
  grabber: {
    position: "absolute",
    width: 40,
    height: 5,
    borderRadius: 3,
  },
  close: { position: "absolute", right: Spacing.lg },
  fullBody: { padding: Spacing.lg, gap: Spacing.md },
  segment: { flexDirection: "row", borderRadius: 10, padding: 3 },
  segmentItem: {
    flex: 1,
    alignItems: "center",
    paddingVertical: Spacing.sm,
    borderRadius: 8,
    minHeight: 44,
    justifyContent: "center",
  },
  ingredients: { borderRadius: 12, padding: Spacing.lg, gap: Spacing.xs },
  startButton: {
    height: Spacing.buttonHeight,
    borderRadius: BorderRadius.button,
    alignItems: "center",
    justifyContent: "center",
  },
});
