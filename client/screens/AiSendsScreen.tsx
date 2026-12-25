import React, { useMemo } from "react";
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { Feather } from "@expo/vector-icons";

import {
  BY_APP,
  type SendRow,
  entryLabel,
  entrySummary,
  entryTime,
  noonOf,
  occasionWords,
  sendRows,
} from "@/components/ai-sends/ai-sends-utils";
import { Button } from "@/components/Button";
import { InlineError } from "@/components/InlineError";
import { stackCardRow } from "@/components/kit/display-utils";
import { ThemedText } from "@/components/ThemedText";
import { FLATLIST_DEFAULTS } from "@/constants/performance";
import { BorderRadius, FontFamily, Spacing } from "@/constants/theme";
import { useAiSends } from "@/hooks/useAiSends";
import { useBottomBudget } from "@/hooks/useBottomBudget";
import { useHeaderContentInset } from "@/hooks/useHeaderContentInset";
import { useLocalToday } from "@/hooks/useLocalToday";
import { useRefreshOnFocus } from "@/hooks/useRefreshOnFocus";
import { useTheme } from "@/hooks/useTheme";
import { getDeviceTimezone } from "@/lib/timezone";
import type { ProfileStackParamList } from "@/navigation/ProfileStackNavigator";

type Nav = NativeStackNavigationProp<ProfileStackParamList, "AiSends">;

const keyOf = (row: SendRow) => row.key;

function EntryRow({
  row: { entry, first, last },
  tz,
  onOpen,
}: {
  row: Extract<SendRow, { type: "entry" }>;
  tz: string;
  onOpen: () => void;
}) {
  const { theme } = useTheme();
  // Beside the words at the accessibility text sizes, the time would leave
  // them a few letters wide.
  const stacked = stackCardRow(useWindowDimensions().fontScale);
  const { title, icon, byApp } = occasionWords(entry);
  const time = (
    <ThemedText type="caption" style={{ color: theme.textSecondary }}>
      {entryTime(entry.createdAt, tz)}
    </ThemedText>
  );
  return (
    <Pressable
      onPress={onOpen}
      accessibilityRole="button"
      accessibilityLabel={entryLabel(entry, tz)}
      style={({ pressed }) => [
        styles.row,
        { backgroundColor: theme.backgroundSecondary },
        stacked && styles.stackedRow,
        first && styles.firstRow,
        last && styles.lastRow,
        !first && [styles.divided, { borderTopColor: theme.border }],
        pressed && { opacity: 0.7 },
      ]}
    >
      <View style={[styles.icon, { backgroundColor: theme.backgroundDefault }]}>
        <Feather
          name={icon}
          size={18}
          color={theme.textSecondary}
          accessible={false}
        />
      </View>
      <View style={styles.words}>
        <ThemedText type="small" style={styles.title}>
          {title}
        </ThemedText>
        <ThemedText type="caption" style={{ color: theme.textSecondary }}>
          {entrySummary(entry)}
        </ThemedText>
        {byApp ? (
          <View
            style={[styles.tag, { backgroundColor: theme.backgroundDefault }]}
          >
            <ThemedText type="caption">{BY_APP}</ThemedText>
          </View>
        ) : null}
        {stacked ? time : null}
      </View>
      {stacked ? null : time}
      <Feather
        name="chevron-right"
        size={18}
        color={theme.textSecondary}
        accessible={false}
      />
    </Pressable>
  );
}

function TryAgain({
  message,
  onPress,
}: {
  message: string;
  onPress: () => void;
}) {
  return (
    <View style={styles.failed}>
      <InlineError message={message} />
      <Button variant="secondary" onPress={onPress}>
        Try again
      </Button>
    </View>
  );
}

/** Settings → What was sent to AI. Kinds of data and times, never the data. */
export default function AiSendsScreen() {
  const { theme } = useTheme();
  const navigation = useNavigation<Nav>();
  const headerInset = useHeaderContentInset(Spacing.lg);
  const bottomBudget = useBottomBudget();
  const { status, sends, isOutdated, hasMore, more, loadMore, retry } =
    useAiSends();
  // The screen stays open behind the Coach's tab.
  useRefreshOnFocus(retry);
  const tz = getDeviceTimezone();
  const today = useLocalToday();
  const rows = useMemo(
    () => sendRows(sends, noonOf(today), tz),
    [sends, today, tz],
  );
  const quiet = { color: theme.textSecondary };

  const footer =
    status === "loading" || more === "loading" ? (
      <ActivityIndicator
        color={theme.textSecondary}
        accessibilityLabel={
          status === "loading"
            ? "Loading what was sent to AI"
            : "Loading older entries"
        }
        style={styles.loading}
      />
    ) : status === "failed" ? (
      <TryAgain
        message="Couldn't load this list. Check your connection."
        onPress={retry}
      />
    ) : more === "failed" ? (
      <TryAgain
        message="Couldn't load older entries. Check your connection."
        onPress={loadMore}
      />
    ) : hasMore ? (
      // Scrolling to the end loads them; this is for when that didn't.
      <Button variant="secondary" onPress={loadMore} style={styles.older}>
        Load older entries
      </Button>
    ) : (
      <View>
        {sends.length === 0 ? (
          <ThemedText type="body" style={styles.nothing}>
            Nothing has been sent since this log started
          </ThemedText>
        ) : null}
        <ThemedText type="caption" style={[styles.end, quiet]}>
          Barcode and food lookups go to food databases, not AI companies, so
          they aren&apos;t in this list.
        </ThemedText>
      </View>
    );

  return (
    <FlatList
      {...FLATLIST_DEFAULTS}
      data={rows}
      keyExtractor={keyOf}
      renderItem={({ item }) =>
        item.type === "day" ? (
          <ThemedText
            type="small"
            accessibilityRole="header"
            style={[styles.day, quiet]}
          >
            {item.label}
          </ThemedText>
        ) : (
          <EntryRow
            row={item}
            tz={tz}
            onOpen={() => navigation.navigate("AiSend", { entry: item.entry })}
          />
        )
      }
      ListHeaderComponent={
        <View>
          <ThemedText type="small" style={quiet}>
            What OCRecipes sent to AI companies for you in the last 90 days.
            Your words and photos aren&apos;t copied here.
          </ThemedText>
          {isOutdated ? (
            <TryAgain
              message="Couldn't refresh this list. The newest entries may be missing."
              onPress={retry}
            />
          ) : null}
        </View>
      }
      ListFooterComponent={footer}
      // After a failure only the button asks again: else each scroll would.
      onEndReached={more === "failed" ? undefined : loadMore}
      onEndReachedThreshold={0.5}
      style={{ backgroundColor: theme.backgroundDefault }}
      contentContainerStyle={{
        paddingTop: headerInset,
        paddingHorizontal: Spacing.lg,
        paddingBottom: bottomBudget + Spacing.xl,
      }}
    />
  );
}

const styles = StyleSheet.create({
  day: {
    fontFamily: FontFamily.semiBold,
    marginTop: Spacing.lg,
    marginBottom: Spacing.sm,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.md,
    minHeight: 64,
    padding: Spacing.md,
  },
  stackedRow: { alignItems: "flex-start" },
  firstRow: {
    borderTopLeftRadius: BorderRadius.card,
    borderTopRightRadius: BorderRadius.card,
  },
  lastRow: {
    borderBottomLeftRadius: BorderRadius.card,
    borderBottomRightRadius: BorderRadius.card,
  },
  divided: { borderTopWidth: StyleSheet.hairlineWidth },
  icon: {
    width: 36,
    height: 36,
    borderRadius: BorderRadius.full,
    alignItems: "center",
    justifyContent: "center",
  },
  words: { flex: 1, gap: 2 },
  tag: {
    alignSelf: "flex-start",
    marginTop: Spacing.xs,
    paddingHorizontal: Spacing.sm,
    paddingVertical: 2,
    borderRadius: BorderRadius.full,
  },
  title: { fontFamily: FontFamily.semiBold },
  failed: { gap: Spacing.md, marginTop: Spacing.lg },
  loading: { marginTop: Spacing.xl },
  older: { marginTop: Spacing.lg },
  nothing: { marginTop: Spacing.xl },
  end: { marginTop: Spacing.lg },
});
