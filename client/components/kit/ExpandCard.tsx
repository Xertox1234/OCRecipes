import React, { useEffect, useEffectEvent, useRef } from "react";
import {
  AccessibilityInfo,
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
import { cardOutline } from "./card-outline";
import { focusForScreenReader } from "@/lib/a11y-focus";
import { useCardOpen, type CardStart } from "./card-memory";
import { stackCardRow } from "./display-utils";
import { savesAreSeen, type OpenAction } from "./expand-card-utils";
import { kitAnimate, rowLanding, useKitMotion } from "./motion";
import { Reveal } from "./Reveal";
import { useKitHaptics } from "./useKitHaptics";

/** A press event's own type; a number only on the old architecture. */
type PressedView = ViewInstance | number;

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
  /** Its own drawing of the title needs `spoken` too. */
  title: React.ReactNode;
  /** For a card that saves what its row says: never cut at two lines. */
  wholeTitle?: boolean;
  /** Its own drawing of the line needs `spoken` too. */
  detail?: React.ReactNode;
  /** Read aloud for the row instead of its title and detail. */
  spoken?: string;
  /** 60 round. */
  picture?: React.ReactNode;
  /** What must not be missed: under the row, before the parts, always. */
  underRow?: React.ReactNode;
  parts: ExpandCardPart[];
  /** Under the outline, whether the card is open or not. */
  actions?: React.ReactNode;
  /** A line above the buttons, there before they are. */
  aboveActions?: React.ReactNode;
  /** For a card that saves: parts that must have been open before `actions` show. */
  needsSeen?: string[];
  /** Its row and parts are off while it saves; what is under it is not. */
  locked?: boolean;
  /** Remembered by this, for a card in a list that unmounts its rows. */
  cardKey?: string;
  /** How it is the first time; after that, as the user left it. */
  start?: CardStart;
  /** Its row, for a screen reader to land on. */
  rowRef?: React.Ref<ViewInstance>;
  /** The card changed size, so the chat can keep it in view. */
  onOpenChange?: (pressed: ViewInstance, space: ViewInstance) => void;
  /** A part is open, from the start or by a press: for one read only then. */
  onPartOpen?: (id: string) => void;
}

const NONE: string[] = [];

/** A card that arrives as one row and opens one part at a time. */
export function ExpandCard({
  title,
  wholeTitle,
  detail,
  spoken,
  picture,
  underRow,
  parts,
  actions,
  aboveActions,
  needsSeen = NONE,
  locked,
  cardKey,
  start = "row",
  rowRef,
  onOpenChange,
  onPartOpen,
}: ExpandCardProps) {
  const { theme } = useTheme();
  const haptic = useKitHaptics();
  const stacked = stackCardRow(useWindowDimensions().fontScale);
  const { open, touched, press: change, see } = useCardOpen(cardKey, start);

  // A part still loading, or one that failed, has shown nothing yet.
  const shown = parts.find((p) => p.id === open.partId);
  const showing =
    shown && (shown.state ?? "ready") === "ready" ? shown.id : null;
  // Counted at once, so a card that starts open has its Save from the start,
  // and written down for when it is closed.
  const seen = new Set(open.seen);
  if (showing !== null) seen.add(showing);
  const writeDown = useEffectEvent(see);
  useEffect(() => {
    if (showing !== null) writeDown(showing);
  }, [showing]);

  const partOpened = useEffectEvent((id: string) => onPartOpen?.(id));
  useEffect(() => {
    if (open.partId !== null) partOpened(open.partId);
  }, [open.partId]);

  /** With no parts the row is all there is. */
  const opens = parts.length > 0;
  const outline = useRef<ViewInstance>(null);
  const press = (
    action: OpenAction,
    pressed: PressedView,
    space: ViewInstance | null,
  ) => {
    haptic("tap");
    change(action);
    if (space && typeof pressed !== "number") onOpenChange?.(pressed, space);
  };

  const words = typeof detail === "string" ? detail : null;
  const name = typeof title === "string" ? title : null;
  const label = spoken ?? [name, words].filter(Boolean).join(", ");
  const lead = (
    <View style={[styles.lead, stacked && styles.stacked]}>
      {stacked ? null : picture}
      <View style={!stacked && styles.share}>
        {name === null ? (
          title
        ) : (
          <ThemedText
            numberOfLines={stacked || wholeTitle ? undefined : 2}
            style={styles.title}
          >
            {name}
          </ThemedText>
        )}
        {words ? (
          <ThemedText type="small" style={{ color: theme.textSecondary }}>
            {words}
          </ThemedText>
        ) : (
          detail
        )}
      </View>
      {stacked ? picture : null}
    </View>
  );

  return (
    <View>
      <View
        ref={outline}
        pointerEvents={locked ? "none" : "auto"}
        style={[styles.outline, cardOutline(theme), locked && styles.locked]}
      >
        {opens ? (
          <Pressable
            ref={rowRef}
            onPress={(e) =>
              press({ type: "row" }, e.currentTarget, outline.current)
            }
            accessibilityRole="button"
            accessibilityLabel={label}
            accessibilityState={{ expanded: open.rowOpen }}
            style={({ pressed }) => [
              styles.row,
              pressed && { backgroundColor: theme.backgroundSecondary },
            ]}
          >
            {lead}
            <Arrow open={open.rowOpen} />
          </Pressable>
        ) : (
          <View
            ref={rowRef}
            accessible
            accessibilityLabel={label}
            style={styles.row}
          >
            {lead}
          </View>
        )}
        {underRow ? <View style={styles.underRow}>{underRow}</View> : null}
        {parts.map((part) => (
          <Part
            key={part.id}
            part={part}
            stacked={stacked}
            shown={open.rowOpen}
            open={open.partId === part.id}
            animate={touched}
            onPress={(pressed, space) =>
              press({ type: "part", id: part.id }, pressed, space)
            }
          />
        ))}
      </View>
      {aboveActions ? <View style={styles.actions}>{aboveActions}</View> : null}
      {actions ? (
        <Reveal open={savesAreSeen(needsSeen, seen)}>
          <View style={styles.actions}>{actions}</View>
        </Reveal>
      ) : null}
    </View>
  );
}

interface PartProps {
  part: ExpandCardPart;
  /** Large text: the count goes under its heading. */
  stacked: boolean;
  /** The card is open, so the heading shows. */
  shown: boolean;
  open: boolean;
  animate: boolean;
  onPress: (heading: PressedView, space: ViewInstance | null) => void;
}

function Part({ part, stacked, shown, open, animate, onPress }: PartProps) {
  const { theme } = useTheme();
  const { reducedMotion } = useKitMotion();
  const heading = useRef<ViewInstance>(null);
  const inside = useRef<ViewInstance>(null);
  /** What opens under the heading: there while closed too, 0 high. */
  const space = useRef<ViewInstance>(null);
  /** Only a press on this heading moves the screen reader. */
  const pressed = useRef(false);
  const follow = (to: typeof inside) => {
    if (!pressed.current) return;
    pressed.current = false;
    focusForScreenReader(to);
  };

  const state = part.state ?? "ready";
  const before = useRef(state);
  useEffect(() => {
    if (before.current === state) return;
    before.current = state;
    if (!open) return;
    // No live region says this too, so both phones are told.
    AccessibilityInfo.announceForAccessibilityWithOptions(
      state === "loading"
        ? `Loading ${part.title}`
        : state === "failed"
          ? `${part.title} didn't load`
          : `${part.title} loaded`,
      { queue: true },
    );
  }, [open, part.title, state]);

  const line = { borderTopColor: theme.border, borderTopWidth: 1 };
  return (
    <>
      <Reveal open={shown}>
        <Pressable
          ref={heading}
          onPress={(e) => {
            pressed.current = true;
            if (open) follow(heading);
            onPress(e.currentTarget, space.current);
          }}
          accessibilityRole="button"
          accessibilityLabel={[part.title, part.count]
            .filter(Boolean)
            .join(", ")}
          accessibilityState={{ expanded: open }}
          style={({ pressed: down }) => [
            styles.heading,
            line,
            down && { backgroundColor: theme.backgroundSecondary },
          ]}
        >
          <View style={[styles.headingWords, stacked && styles.stackedHeading]}>
            <ThemedText
              type="small"
              style={[styles.partTitle, !stacked && styles.share]}
            >
              {part.title}
            </ThemedText>
            {part.count ? (
              <ThemedText type="small" style={{ color: theme.textSecondary }}>
                {part.count}
              </ThemedText>
            ) : null}
          </View>
          <Arrow open={open} />
        </Pressable>
      </Reveal>
      <View ref={space} collapsable={false}>
        <Reveal open={open} onOpened={() => follow(inside)}>
          <View ref={inside} collapsable={false} style={styles.content}>
            {state === "loading" ? (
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
            ) : state === "failed" && !part.onRetry ? (
              <View style={styles.failed}>
                <ThemedText type="small">{"This didn't load."}</ThemedText>
              </View>
            ) : state === "failed" ? (
              <Pressable
                onPress={() => {
                  // This button is about to go; the heading stays.
                  focusForScreenReader(heading);
                  part.onRetry?.();
                }}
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
                <Animated.View
                  key={i}
                  entering={rowLanding(i, reducedMotion || !animate)}
                >
                  {row}
                </Animated.View>
              ))
            )}
          </View>
        </Reveal>
      </View>
    </>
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
      <Feather
        name="chevron-down"
        size={20}
        color={theme.textSecondary}
        accessible={false}
      />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  actions: { paddingTop: Spacing.sm },
  outline: { overflow: "hidden" },
  locked: { opacity: 0.6 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.md,
    padding: Spacing.md,
    minHeight: 44,
  },
  underRow: { paddingHorizontal: Spacing.md, paddingBottom: Spacing.md },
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
  headingWords: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
  },
  stackedHeading: {
    flexDirection: "column",
    alignItems: "flex-start",
    gap: 0,
    paddingVertical: Spacing.sm,
  },
  partTitle: { fontFamily: FontFamily.semiBold },
  content: { paddingHorizontal: Spacing.md, paddingBottom: Spacing.md },
  loading: { gap: Spacing.sm, paddingVertical: Spacing.sm },
  failed: { minHeight: 44, justifyContent: "center" },
  retry: { fontFamily: FontFamily.semiBold, textDecorationLine: "underline" },
});
