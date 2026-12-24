/**
 * Coach v2: searching the chat, over the whole chat (Phase 5, step 4). Its
 * screen holds the search, so the chat can step through the results after this
 * has closed.
 * Spec: docs/superpowers/specs/2026-12-24-coach-v2-phase5-compose-remember-design.md
 */
import React, {
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  AccessibilityInfo,
  BackHandler,
  FlatList,
  Keyboard,
  Platform,
  Pressable,
  StyleSheet,
  type TextInputInstance,
  View,
} from "react-native";
import { Feather } from "@expo/vector-icons";
import Animated, { FadeIn } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Chip } from "@/components/Chip";
import { FocusField } from "@/components/FocusField";
import { FocusTextInput } from "@/components/FocusTextInput";
import { ThemedText } from "@/components/ThemedText";
import { Button, KitText } from "@/components/kit";
import { useKitMotion } from "@/components/kit/motion";
import { useFieldFocus } from "@/components/useFieldFocus";
import { FLATLIST_DEFAULTS } from "@/constants/performance";
import { BorderRadius, FontFamily, Spacing } from "@/constants/theme";
import type { PastOutcome } from "@/hooks/useCoachPast";
import type { CoachSearchState } from "@/hooks/useCoachSearch";
import { useTheme } from "@/hooks/useTheme";
import { focusForScreenReader } from "@/lib/a11y-focus";
import {
  readChatSearches,
  saveChatSearches,
  withChatSearch,
} from "@/lib/recent-chat-searches";
import { CHAT_SEARCH_KINDS } from "@shared/constants/chat-search";
import { CHAT_SEARCH_MAX } from "@shared/lib/chat-search";
import type { ChatSearchResult } from "@shared/schemas/chat-search";
import {
  SEARCH_KINDS,
  type SearchRow,
  markWords,
  resultView,
  searchRows,
  spokenLine,
} from "./chat-search-utils";

const NOT_OPENED = "That didn't open. Check your connection and try again.";
const NOT_LOADED =
  "The search didn't load. Check your connection and try again.";
const OLDER_NOT_LOADED = "Older results didn't load.";
const SAY_AFTER_MS = 500;
const GONE = "That message isn't there any more.";

const announce = (words: string) =>
  AccessibilityInfo.announceForAccessibility(words);

function IconButton({
  icon,
  size,
  label,
  onPress,
}: {
  icon: "chevron-left" | "x";
  size: number;
  label: string;
  onPress: () => void;
}) {
  const { theme } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={styles.iconButton}
    >
      <Feather
        name={icon}
        size={size}
        color={theme.text}
        accessible={false}
        importantForAccessibility="no-hide-descendants"
      />
    </Pressable>
  );
}

/** A round icon, a line and what it is: a result, or a search made before. */
function Row({
  icon,
  label,
  caption,
  onPress,
  children,
}: {
  icon: React.ComponentProps<typeof Feather>["name"];
  label: string;
  caption?: string;
  onPress: () => void;
  children: React.ReactNode;
}) {
  const { theme } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [
        styles.row,
        { borderBottomColor: theme.border },
        pressed && { backgroundColor: theme.backgroundSecondary },
      ]}
    >
      <View
        style={[styles.icon, { backgroundColor: theme.backgroundSecondary }]}
      >
        <Feather
          name={icon}
          size={16}
          color={theme.text}
          accessible={false}
          importantForAccessibility="no-hide-descendants"
        />
      </View>
      <View style={styles.words}>
        <ThemedText type="small" numberOfLines={3}>
          {children}
        </ThemedText>
        {caption ? <KitText variant="caption">{caption}</KitText> : null}
      </View>
    </Pressable>
  );
}

function Result({
  result,
  typed,
  opening,
  onOpen,
}: {
  result: ChatSearchResult;
  typed: string;
  opening: boolean;
  onOpen: (messageId: number) => void;
}) {
  const { theme } = useTheme();
  const { icon, kind, line } = resultView(result);
  return (
    <Row
      icon={icon}
      label={spokenLine(line, kind)}
      caption={opening ? "Opening…" : kind}
      onPress={() => onOpen(result.messageId)}
    >
      {markWords(line, typed).map((part, i) =>
        part.marked ? (
          <ThemedText
            key={i}
            type="small"
            style={[styles.mark, { backgroundColor: theme.backgroundTertiary }]}
          >
            {part.text}
          </ThemedText>
        ) : (
          part.text
        ),
      )}
    </Row>
  );
}

export default function CoachSearch({
  fieldRef: field,
  search,
  active,
  today,
  tz,
  userId,
  onOpen,
  onCancel,
  onClose,
}: {
  /** The field: a screen reader goes there from the menu too. */
  fieldRef: React.RefObject<TextInputInstance | null>;
  search: CoachSearchState;
  /** Its screen is in front: Android's Back is the search's. */
  active: boolean;
  today: string;
  /** The zone the chat's own days are counted in. */
  tz: string;
  userId: string | null;
  /** Opens the chat at a message. Its screen closes this once it has. */
  onOpen: (messageId: number) => Promise<PastOutcome>;
  /** Takes back a message still opening. */
  onCancel: () => void;
  onClose: () => void;
}) {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const { reducedMotion } = useKitMotion();
  const focus = useFieldFocus();
  const { typed, kind, status, results, hasMore, more } = search;

  const [recent, setRecent] = useState<string[]>([]);
  useEffect(() => {
    let here = true;
    void readChatSearches(userId).then((list) => here && setRecent(list));
    return () => {
      here = false;
    };
  }, [userId]);
  const remember = () => {
    const next = withChatSearch(recent, typed);
    setRecent(next);
    saveChatSearches(userId, next);
  };

  useEffect(() => focusForScreenReader(field), [field]);
  // Also when something else closes it.
  useEffect(() => onCancel, [onCancel]);
  const close = useEffectEvent(() => onClose());
  useEffect(() => {
    if (!active) return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      close();
      return true;
    });
    return () => sub.remove();
  }, [active]);

  const sayFound = useEffectEvent(() => {
    const n = results.length;
    announce(
      n === 0
        ? "Nothing found"
        : hasMore
          ? `More than ${n} results`
          : `${n} result${n === 1 ? "" : "s"}`,
    );
  });
  useEffect(() => {
    // A moment later: the field takes the focus as the search opens, and
    // would talk over it.
    const timer = setTimeout(() => {
      if (status === "ready") sayFound();
      // On Android the message says it itself.
      if (status === "failed" && Platform.OS === "ios") announce(NOT_LOADED);
    }, SAY_AFTER_MS);
    return () => clearTimeout(timer);
  }, [status, kind]);
  // Not one that had failed before the search was opened again.
  const moreBefore = useRef(more);
  useEffect(() => {
    if (more === "failed" && moreBefore.current !== "failed") {
      announce(OLDER_NOT_LOADED);
    }
    moreBefore.current = more;
  }, [more]);

  /** The result being opened, and why the last one did not. */
  const [opening, setOpening] = useState<number | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const open = async (messageId: number) => {
    if (opening !== null) return;
    Keyboard.dismiss();
    remember();
    setProblem(null);
    setOpening(messageId);
    const outcome = await onOpen(messageId);
    // Another may be opening by now.
    setOpening((now) => (now === messageId ? null : now));
    if (outcome !== "failed" && outcome !== "nothing") return;
    const words = outcome === "failed" ? NOT_OPENED : GONE;
    setProblem(words);
    announce(words);
  };

  /** Looking for something else: a result still opening is not wanted. */
  const dropOpening = () => {
    setProblem(null);
    if (opening === null) return;
    onCancel();
    setOpening(null);
  };
  const setTyped = (words: string) => {
    dropOpening();
    search.setTyped(words);
  };
  const setKind = (next: CoachSearchState["kind"]) => {
    dropOpening();
    search.setKind(next);
  };

  const rows = useMemo(
    () => searchRows(results, today, tz),
    [results, today, tz],
  );
  const nothing = `Nothing for “${typed.trim()}”`;

  const beforeTyping = (
    <>
      {recent.length > 0 ? <DayHeading label="Recent searches" /> : null}
      {recent.map((r) => (
        <Row
          key={r}
          icon="clock"
          label={`Search for ${r}`}
          onPress={() => setTyped(r)}
        >
          {r}
        </Row>
      ))}
      <View style={styles.hint}>
        <KitText variant="secondary">
          You can also just ask in the chat, like “What did I have for lunch on
          Tuesday?”
        </KitText>
      </View>
    </>
  );
  const instead =
    status === "idle" ? (
      typed.trim() ? (
        <View style={styles.hint}>
          <KitText variant="secondary">Type at least two letters.</KitText>
        </View>
      ) : (
        beforeTyping
      )
    ) : status === "loading" ? (
      <View style={styles.hint}>
        <KitText variant="secondary">Searching…</KitText>
      </View>
    ) : status === "failed" ? (
      <View style={styles.middle}>
        <View style={styles.message} accessibilityLiveRegion="assertive">
          <KitText variant="title">{"The search didn't load."}</KitText>
          <KitText variant="secondary">
            Check your connection and try again.
          </KitText>
        </View>
        <Button
          variant="secondary"
          onPress={search.retry}
          accessibilityLabel="Try again"
        >
          Try again
        </Button>
      </View>
    ) : (
      <View style={styles.middle}>
        <KitText variant="title">
          {kind ? `${nothing} in ${SEARCH_KINDS[kind].filter}` : nothing}
        </KitText>
        <KitText variant="secondary">
          {kind
            ? "Try fewer words, or look in everything."
            : "Try fewer words."}
        </KitText>
        {kind ? (
          <Button
            variant="secondary"
            onPress={() => setKind(null)}
            accessibilityLabel="Search everything"
          >
            Search everything
          </Button>
        ) : null}
      </View>
    );

  return (
    <Animated.View
      entering={reducedMotion ? undefined : FadeIn.duration(150)}
      // Gone at once: while a modal view fades out, a screen reader can't
      // leave it for the message.
      style={[
        StyleSheet.absoluteFill,
        { backgroundColor: theme.backgroundRoot, paddingTop: insets.top },
      ]}
      accessibilityViewIsModal
      onAccessibilityEscape={onClose}
      testID="coach-search"
    >
      <View style={styles.top}>
        <IconButton
          icon="chevron-left"
          size={24}
          label="Back to the chat"
          onPress={onClose}
        />
        <FocusField
          focus={focus}
          style={[
            styles.field,
            { backgroundColor: theme.surface, borderColor: theme.border },
          ]}
        >
          <Feather
            name="search"
            size={18}
            color={theme.textSecondary}
            accessible={false}
            importantForAccessibility="no-hide-descendants"
          />
          <FocusTextInput
            ref={field}
            focusRing={false}
            onFocus={focus.onFocus}
            onBlur={focus.onBlur}
            value={typed}
            onChangeText={setTyped}
            onSubmitEditing={remember}
            maxLength={CHAT_SEARCH_MAX}
            autoFocus={typed === ""}
            autoCorrect={false}
            returnKeyType="search"
            placeholder="Search your chat"
            placeholderTextColor={theme.textSecondary}
            accessibilityLabel="Search your chat"
            style={[styles.input, { color: theme.text }]}
          />
          {typed ? (
            <IconButton
              icon="x"
              size={18}
              label="Clear"
              onPress={() => {
                setTyped("");
                field.current?.focus();
              }}
            />
          ) : null}
        </FocusField>
      </View>
      <View style={styles.filters}>
        {CHAT_SEARCH_KINDS.map((k) => (
          <Chip
            key={k}
            variant="tab"
            accessibilityRole="button"
            label={SEARCH_KINDS[k].filter}
            selected={kind === k}
            onPress={() => setKind(kind === k ? null : k)}
          />
        ))}
      </View>
      {problem ? (
        <View style={styles.problem}>
          <KitText variant="secondary">{problem}</KitText>
        </View>
      ) : null}
      <FlatList<SearchRow>
        {...FLATLIST_DEFAULTS}
        // A screen reader can't reach a clipped row.
        removeClippedSubviews={false}
        data={rows}
        keyExtractor={(row) => row.key}
        renderItem={({ item }) =>
          item.type === "day" ? (
            <DayHeading label={item.label} />
          ) : (
            <Result
              result={item.result}
              typed={typed}
              opening={opening === item.result.messageId}
              onOpen={(id) => void open(id)}
            />
          )
        }
        extraData={opening}
        ListEmptyComponent={instead}
        ListFooterComponent={
          more === "loading" ? (
            <View style={styles.hint}>
              <KitText variant="secondary">Loading more…</KitText>
            </View>
          ) : more === "failed" ? (
            <View style={styles.middle}>
              <KitText variant="secondary">{OLDER_NOT_LOADED}</KitText>
              <Button
                variant="secondary"
                size="compact"
                onPress={search.loadMore}
                accessibilityLabel="Load older results"
              >
                Try again
              </Button>
            </View>
          ) : undefined
        }
        // Not after a failed page: the list would ask again on every scroll.
        onEndReached={more === "idle" ? search.loadMore : undefined}
        onEndReachedThreshold={0.5}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        automaticallyAdjustKeyboardInsets={Platform.OS === "ios"}
        contentContainerStyle={[
          styles.list,
          { paddingBottom: insets.bottom + Spacing.xl },
        ]}
      />
    </Animated.View>
  );
}

function DayHeading({ label }: { label: string }) {
  const { theme } = useTheme();
  return (
    <View accessible accessibilityRole="header" accessibilityLabel={label}>
      <ThemedText
        type="small"
        style={[styles.day, { color: theme.textSecondary }]}
      >
        {label}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  top: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.xs,
    paddingTop: Spacing.xs,
    paddingLeft: Spacing.xs,
    paddingRight: Spacing.md,
  },
  iconButton: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  field: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
    minHeight: 48,
    paddingLeft: Spacing.md,
    borderWidth: 1,
    borderRadius: BorderRadius.chip,
  },
  input: {
    flex: 1,
    minHeight: 44,
    paddingVertical: Spacing.sm,
    fontFamily: FontFamily.regular,
    fontSize: 16,
  },
  filters: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: Spacing.sm,
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.sm,
  },
  problem: { paddingHorizontal: Spacing.lg, paddingBottom: Spacing.sm },
  list: { paddingHorizontal: Spacing.lg },
  day: {
    fontFamily: FontFamily.semiBold,
    fontWeight: "600",
    paddingTop: Spacing.lg,
    paddingBottom: Spacing.xs,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.md,
    minHeight: 56,
    paddingVertical: Spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  icon: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  words: { flex: 1 },
  mark: { fontFamily: FontFamily.bold, fontWeight: "700" },
  hint: { paddingVertical: Spacing.lg },
  middle: {
    alignItems: "center",
    gap: Spacing.sm,
    paddingVertical: Spacing["3xl"],
  },
  message: { alignItems: "center", gap: Spacing.sm },
});
