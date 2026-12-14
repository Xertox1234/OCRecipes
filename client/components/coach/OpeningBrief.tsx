import { useEffect, useRef, useState } from "react";
import { AccessibilityInfo, StyleSheet, View } from "react-native";
import Animated, { FadeIn } from "react-native-reanimated";
import { useTheme } from "@/hooks/useTheme";
import { useAccessibility } from "@/hooks/useAccessibility";
import { PressableScale } from "@/components/PressableScale";
import { ThemedText } from "@/components/ThemedText";
import { BorderRadius, FontFamily, Spacing } from "@/constants/theme";
import { chatReplyTextFadeMs } from "@/constants/animations";
import { hasUsedFeature } from "@/lib/feature-tips-storage";
import { withFeatureChip } from "./coach-feature-chip";
import BriefStatTiles from "./BriefStatTiles";
import type { BriefAction, RenderedBrief } from "@shared/lib/opening-brief";

const MAX_CHIPS = 3;
const AVATAR_DOT = 22;
const ROW_GAP = 9;

interface OpeningBriefProps {
  brief: RenderedBrief;
  /** Chips and reminder answers: sent as the user's message. */
  onSend: (message: string) => void;
  /** A missed-meal reminder's Log button. */
  onQuickLog: () => void;
  /** Fires once when the brief first shows. */
  onShown?: () => void;
  /** "Not today": clear just this reminder type; the brief sends nothing. */
  onDismiss?: (reminderType: "meal-log") => void;
  /** "Drop it": archive the commitment, then send `message`. */
  onDrop?: (notebookEntryId: number, message: string) => void;
}

/** Server chips, with room kept for one feature the person hasn't used. */
function chipsFor(suggestions: readonly string[]): string[] {
  if (suggestions.length === 0) return [];
  const [feature] = withFeatureChip([], hasUsedFeature);
  return feature
    ? [...suggestions.slice(0, MAX_CHIPS - 1), feature]
    : suggestions.slice(0, MAX_CHIPS);
}

/**
 * The coach's opening message in a new chat (spec 2026-11-08): greeting,
 * the day's recap, one pointer and reply chips — or, when a reminder lit the
 * Coach tab dot, that reason first with buttons that answer it. Laid out like
 * an assistant message in `ChatBubble` (avatar dot + text column).
 *
 * The spoken text is its own `accessible` group; the buttons and chips sit
 * beside it, never inside, so VoiceOver can still reach them.
 */
export default function OpeningBrief({
  brief,
  onSend,
  onQuickLog,
  onShown,
  onDismiss,
  onDrop,
}: OpeningBriefProps) {
  const { theme } = useTheme();
  const { reducedMotion } = useAccessibility();
  const shown = useRef(false);
  useEffect(() => {
    if (shown.current) return;
    shown.current = true;
    onShown?.();
  }, [onShown]);

  const [dismissed, setDismissed] = useState(false);
  const runAction = (action: BriefAction) => {
    switch (action.kind) {
      case "quick-log":
        onQuickLog();
        return;
      case "send":
        onSend(action.message);
        return;
      case "dismiss":
        setDismissed(true);
        // The reminder and its buttons vanish; the recap takes their place.
        AccessibilityInfo.announceForAccessibility("Okay, not today.");
        onDismiss?.(action.reminderType);
        return;
      case "drop":
        onDrop?.(action.notebookEntryId, action.message);
        return;
    }
  };

  const chips = chipsFor(brief.suggestions);
  const reminder = dismissed ? null : brief.reminder;
  // One flowing sentence run for screen readers (the saved text uses blank
  // lines between parts).
  const spoken = reminder
    ? `${brief.greeting} ${reminder.lead}`
    : dismissed
      ? `${brief.greeting} ${brief.recap}`
      : brief.text.replace(/\n+/g, " ");

  return (
    <Animated.View
      entering={
        reducedMotion ? undefined : FadeIn.duration(chatReplyTextFadeMs)
      }
      style={styles.container}
    >
      <View style={styles.row}>
        <View
          style={[styles.avatarDot, { backgroundColor: theme.accentSolid }]}
        />
        <View style={styles.column}>
          <View
            accessible
            accessibilityRole="text"
            accessibilityLabel={`NutriCoach: ${spoken}`}
          >
            <ThemedText style={[styles.text, styles.greeting]}>
              {brief.greeting}
            </ThemedText>
            {reminder ? (
              <View style={[styles.reminder, { borderLeftColor: theme.link }]}>
                <ThemedText style={styles.text}>{reminder.lead}</ThemedText>
              </View>
            ) : (
              <>
                <ThemedText style={styles.text}>{brief.recap}</ThemedText>
                <BriefStatTiles stats={brief.stats} />
                {brief.pointer && (
                  <ThemedText style={styles.text}>{brief.pointer}</ThemedText>
                )}
              </>
            )}
          </View>

          {reminder && (
            <>
              <View style={styles.actions}>
                {reminder.actions.map((action, i) => (
                  <PressableScale
                    key={action.label}
                    onPress={() => runAction(action)}
                    accessibilityRole="button"
                    accessibilityLabel={`${action.label}, ${reminder.lead}`}
                    style={[
                      styles.action,
                      i === 0
                        ? { backgroundColor: theme.accentSolid }
                        : { borderColor: theme.link, borderWidth: 1 },
                    ]}
                  >
                    <ThemedText
                      type="small"
                      style={{
                        color: i === 0 ? theme.buttonText : theme.link,
                        fontFamily: FontFamily.medium,
                      }}
                    >
                      {action.label}
                    </ThemedText>
                  </PressableScale>
                ))}
              </View>
              <ThemedText
                style={[styles.text, styles.afterActions]}
                accessibilityLabel={`NutriCoach: ${brief.recap}`}
              >
                {brief.recap}
              </ThemedText>
            </>
          )}
        </View>
      </View>

      {chips.length > 0 && (
        // Starter prompts wrap onto a second line rather than scroll sideways:
        // a long first prompt used to push the others off the edge unseen.
        <View testID="brief-starters" style={styles.chips}>
          {chips.map((chip) => (
            <PressableScale
              key={chip}
              scaleTo={0.95}
              onPress={() => onSend(chip)}
              accessibilityRole="button"
              accessibilityLabel={chip}
              style={[styles.chip, { borderColor: theme.border }]}
            >
              <ThemedText type="small" style={{ color: theme.link }}>
                {chip}
              </ThemedText>
            </PressableScale>
          ))}
        </View>
      )}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: { paddingTop: Spacing.md, marginBottom: Spacing.sm },
  row: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: ROW_GAP,
    paddingHorizontal: Spacing.lg,
  },
  avatarDot: {
    width: AVATAR_DOT,
    height: AVATAR_DOT,
    borderRadius: AVATAR_DOT / 2,
    marginTop: 2,
    flexShrink: 0,
  },
  column: { flex: 1, gap: Spacing.sm },
  text: { fontSize: 15, lineHeight: 23, fontFamily: FontFamily.regular },
  // The first line of a new chat reads as its heading, a step above the body.
  greeting: { fontFamily: FontFamily.semiBold, fontSize: 24, lineHeight: 32 },
  reminder: { borderLeftWidth: 3, paddingLeft: Spacing.sm, marginTop: 2 },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: Spacing.sm },
  action: {
    minHeight: 44,
    justifyContent: "center",
    borderRadius: BorderRadius.lg,
    paddingHorizontal: Spacing.lg,
  },
  afterActions: { marginTop: Spacing.xs },
  // Indented to the text column (row padding + avatar dot + row gap).
  chips: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: Spacing.sm,
    marginTop: Spacing.md,
    paddingLeft: Spacing.lg + AVATAR_DOT + ROW_GAP,
    paddingRight: Spacing.lg,
  },
  chip: {
    minHeight: 44,
    justifyContent: "center",
    borderRadius: BorderRadius.lg,
    borderWidth: 1,
    paddingHorizontal: Spacing.md,
  },
});
