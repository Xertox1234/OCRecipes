import React, { useCallback } from "react";
import {
  AccessibilityInfo,
  View,
  Pressable,
  Alert,
  StyleSheet,
  ActivityIndicator,
  ScrollView,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useNavigation } from "@react-navigation/native";
import { Feather } from "@expo/vector-icons";
import { usePremiumFeature } from "@/hooks/usePremiumFeatures";
import { useTheme } from "@/hooks/useTheme";
import { PressableScale } from "@/components/PressableScale";
import { useToast } from "@/context/ToastContext";
import {
  useNotebookEntries,
  useConfirmNotebookEntries,
  useRejectNotebookEntries,
  useClearNotebook,
} from "@/hooks/useNotebook";
import { PastDays } from "@/components/coach/PastDays";
import { ThemedText } from "@/components/ThemedText";
import { EmptyState, OfflineEmptyState } from "@/components/EmptyState";
import { isPausedWithoutData } from "@/components/empty-state-utils";
import {
  Spacing,
  BorderRadius,
  FontFamily,
  MAX_FONT_SCALE_CONSTRAINED,
} from "@/constants/theme";
import {
  groupForPage,
  type PageItem,
} from "@/components/coach/what-coach-knows-utils";
import type { NotebookScreenNavigationProp } from "@/types/navigation";

/**
 * "What Coach knows" (visible memory R3, approved mockup A): what the coach
 * remembers, as plain sentences grouped by meaning. A memory the coach saved
 * quietly asks "Is this right?" — confirming it is what lets the coach bring
 * it up. Interpretations, summaries and feelings are never shown.
 */
export default function NotebookScreen() {
  const { theme } = useTheme();
  const toast = useToast();
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<NotebookScreenNavigationProp>();
  const isPro = usePremiumFeature("coachPro");

  const {
    data: entries,
    isLoading,
    isError,
    fetchStatus,
    refetch,
  } = useNotebookEntries({ status: "active" });
  const page = groupForPage(entries ?? []);
  const isEmpty =
    page.goals.length + page.preferences.length + page.trying.length === 0 &&
    page.howCoachTalks === null;

  const { mutate: confirm } = useConfirmNotebookEntries();
  const { mutate: reject } = useRejectNotebookEntries();
  const { mutate: clear } = useClearNotebook();

  const openEntry = useCallback(
    (id: number) => navigation.navigate("NotebookEntry", { entryId: id }),
    [navigation],
  );
  const handleConfirm = (id: number, text: string) =>
    confirm([id], {
      onSuccess: () =>
        AccessibilityInfo.announceForAccessibility(`Saved: ${text}`),
      onError: () => toast.error("Couldn't save that. Please try again."),
    });
  const handleRemove = (id: number, text: string) =>
    reject([id], {
      onSuccess: () =>
        AccessibilityInfo.announceForAccessibility(`Removed: ${text}`),
      onError: () => toast.error("Couldn't remove that. Please try again."),
    });
  const handleClear = () =>
    Alert.alert(
      "Clear everything Coach knows?",
      "Coach will forget all your goals, preferences, the things you're trying and its notes about past days. This can't be undone.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Clear everything",
          style: "destructive",
          onPress: () =>
            clear(undefined, {
              onError: () =>
                toast.error("Couldn't clear your notebook. Please try again."),
            }),
        },
      ],
    );

  const renderItem = (item: PageItem) =>
    item.confirmed ? (
      <Pressable
        key={item.id}
        onPress={() => openEntry(item.id)}
        style={({ pressed }) => [
          styles.item,
          { backgroundColor: theme.backgroundSecondary },
          pressed && { opacity: 0.7 },
        ]}
        accessibilityRole="button"
        accessibilityLabel={item.text}
        accessibilityHint="Opens it to edit or remove"
      >
        <ThemedText type="body" style={styles.itemText}>
          {item.text}
        </ThemedText>
        <Feather
          name="chevron-right"
          size={16}
          color={theme.textSecondary}
          accessible={false}
        />
      </Pressable>
    ) : (
      <View
        key={item.id}
        style={[
          styles.item,
          styles.itemAsk,
          { backgroundColor: theme.backgroundSecondary },
        ]}
      >
        <ThemedText type="body" style={styles.itemText}>
          {item.text}
        </ThemedText>
        <View style={styles.askRow}>
          {/* textSecondary, not link: link on this card's background is
              about 4.4:1, under the 4.5:1 that small text needs. */}
          <ThemedText type="small" style={{ color: theme.textSecondary }}>
            Is this right?
          </ThemedText>
          <Pressable
            onPress={() => handleConfirm(item.id, item.text)}
            style={[styles.pill, { backgroundColor: theme.text }]}
            accessibilityRole="button"
            accessibilityLabel={`Yes, that's right: ${item.text}`}
          >
            <ThemedText
              type="small"
              style={[styles.pillText, { color: theme.backgroundRoot }]}
            >
              Yes
            </ThemedText>
          </Pressable>
          <Pressable
            onPress={() => openEntry(item.id)}
            style={[
              styles.pill,
              { borderColor: theme.textSecondary, borderWidth: 1 },
            ]}
            accessibilityRole="button"
            accessibilityLabel={`Edit: ${item.text}`}
          >
            <ThemedText
              type="small"
              style={[styles.pillText, { color: theme.textSecondary }]}
            >
              Edit
            </ThemedText>
          </Pressable>
          <Pressable
            onPress={() => handleRemove(item.id, item.text)}
            style={[
              styles.pill,
              { borderColor: theme.textSecondary, borderWidth: 1 },
            ]}
            accessibilityRole="button"
            accessibilityLabel={`Remove: ${item.text}`}
          >
            <ThemedText
              type="small"
              style={[styles.pillText, { color: theme.textSecondary }]}
            >
              Remove
            </ThemedText>
          </Pressable>
        </View>
      </View>
    );

  const group = (title: string, items: PageItem[]) =>
    items.length === 0 ? null : (
      <View style={styles.group} key={title}>
        <ThemedText
          type="caption"
          style={[styles.groupTitle, { color: theme.textSecondary }]}
          accessibilityRole="header"
        >
          {title}
        </ThemedText>
        {items.map(renderItem)}
      </View>
    );

  const hasEntries = !isLoading && !isError && !isEmpty;
  let body: React.ReactNode;
  if (isLoading) {
    body = <ActivityIndicator style={styles.loading} color={theme.link} />;
  } else if (isError) {
    body = (
      <EmptyState
        variant="temporary"
        icon="alert-circle"
        title="Couldn't load your notebook"
        description="Something went wrong. Tap below to try again."
        actionLabel="Try Again"
        onAction={() => {
          void refetch();
        }}
      />
    );
  } else if (isPausedWithoutData(fetchStatus, (entries?.length ?? 0) > 0)) {
    body = <OfflineEmptyState what="notebook" />;
  } else if (isEmpty) {
    body = (
      <ThemedText
        type="small"
        style={[styles.empty, { color: theme.textSecondary }]}
      >
        Coach hasn&apos;t saved anything yet. Things you tell it about your
        goals and preferences show up here.
      </ThemedText>
    );
  } else {
    body = (
      <>
        {group("Goals", page.goals)}
        {group("Preferences", page.preferences)}
        {group("Trying", page.trying)}
        {page.howCoachTalks && (
          <View style={styles.group}>
            <ThemedText
              type="caption"
              style={[styles.groupTitle, { color: theme.textSecondary }]}
              accessibilityRole="header"
            >
              How Coach talks to you
            </ThemedText>
            <ThemedText
              type="small"
              style={[
                styles.soft,
                {
                  backgroundColor: theme.backgroundSecondary,
                  color: theme.textSecondary,
                },
              ]}
            >
              {page.howCoachTalks}
            </ThemedText>
          </View>
        )}
      </>
    );
  }

  return (
    <View
      accessibilityViewIsModal
      style={[
        styles.container,
        { backgroundColor: theme.backgroundDefault, paddingTop: insets.top },
      ]}
    >
      <View style={[styles.header, { borderBottomColor: theme.border }]}>
        <ThemedText
          type="h4"
          maxScale={MAX_FONT_SCALE_CONSTRAINED}
          style={styles.title}
        >
          What Coach knows
        </ThemedText>
        <View style={styles.headerActions}>
          {isPro && (
            <PressableScale
              onPress={() => navigation.navigate("NotebookEntry", {})}
              style={styles.newTarget}
              accessibilityRole="button"
              accessibilityLabel="Add something for Coach to know"
            >
              <View style={[styles.newBtn, { backgroundColor: theme.text }]}>
                <ThemedText
                  type="small"
                  maxScale={MAX_FONT_SCALE_CONSTRAINED}
                  style={[styles.newBtnText, { color: theme.backgroundRoot }]}
                >
                  + Add
                </ThemedText>
              </View>
            </PressableScale>
          )}
          <Pressable
            onPress={() => navigation.goBack()}
            style={({ pressed }) => [
              styles.closeBtn,
              pressed && { opacity: 0.7 },
            ]}
            accessibilityRole="button"
            accessibilityLabel="Close"
          >
            <Feather name="x" size={24} color={theme.text} accessible={false} />
          </Pressable>
        </View>
      </View>
      <ScrollView
        contentContainerStyle={[
          styles.list,
          { paddingBottom: insets.bottom + Spacing.lg },
        ]}
      >
        {/* Loads on its own: an empty or failed notebook must not hide it. */}
        <PastDays />
        {!isLoading && !isError && (
          <ThemedText
            type="small"
            style={[styles.lede, { color: theme.textSecondary }]}
          >
            {isPro
              ? "Coach uses these to tailor advice. Remove anything that's wrong."
              : "Without Pro, Coach doesn't use these in chat. You can still see and remove them."}
          </ThemedText>
        )}
        {body}
        {hasEntries && (
          <Pressable
            onPress={handleClear}
            style={styles.clear}
            accessibilityRole="button"
            accessibilityLabel="Clear everything Coach knows"
          >
            <ThemedText type="small" style={{ color: theme.link }}>
              Clear everything Coach knows
            </ThemedText>
          </Pressable>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: Spacing.sm,
    paddingHorizontal: Spacing.md,
    // Header stays 56pt: the 44pt targets below plus 6pt either side (it was
    // 12pt either side around the 32pt + Add pill).
    paddingVertical: 6,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  title: { flexShrink: 1 },
  headerActions: { flexDirection: "row", alignItems: "center" },
  newTarget: { minHeight: 44, justifyContent: "center" },
  closeBtn: {
    minWidth: 44,
    minHeight: 44,
    marginLeft: Spacing.sm,
    alignItems: "center",
    justifyContent: "center",
  },
  newBtn: {
    paddingHorizontal: Spacing.md,
    paddingVertical: 6,
    borderRadius: BorderRadius.full,
  },
  newBtnText: { fontFamily: FontFamily.semiBold },
  list: { padding: Spacing.md, gap: Spacing.md },
  lede: { lineHeight: 20 },
  group: { gap: Spacing.sm },
  groupTitle: {
    fontFamily: FontFamily.semiBold,
    letterSpacing: 0.6,
    textTransform: "uppercase",
  },
  item: {
    borderRadius: BorderRadius.md,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    minHeight: 48,
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
  },
  itemAsk: { flexDirection: "column", alignItems: "stretch" },
  itemText: { flex: 1 },
  askRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: Spacing.sm,
    marginTop: Spacing.xs,
  },
  pill: {
    minHeight: 44,
    justifyContent: "center",
    borderRadius: BorderRadius.lg,
    paddingHorizontal: Spacing.md,
  },
  pillText: { fontFamily: FontFamily.medium },
  soft: {
    borderRadius: BorderRadius.md,
    padding: Spacing.md,
    overflow: "hidden",
  },
  clear: { minHeight: 44, justifyContent: "center", marginTop: Spacing.sm },
  loading: { marginTop: Spacing.xl },
  empty: { textAlign: "center", marginTop: Spacing.xl, lineHeight: 20 },
});
