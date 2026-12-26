import React, { useCallback, useEffect } from "react";
import {
  ActivityIndicator,
  View,
  ScrollView,
  StyleSheet,
  Platform,
  Pressable,
  AccessibilityInfo,
} from "react-native";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/Button";
import { ThemedText } from "@/components/ThemedText";
import { Toggle } from "@/components/kit/Toggle";
import { useTheme } from "@/hooks/useTheme";
import { useBottomBudget } from "@/hooks/useBottomBudget";
import { useHeaderContentInset } from "@/hooks/useHeaderContentInset";
import { useNotificationPermission } from "@/hooks/useNotificationPermission";
import { useToast } from "@/context/ToastContext";
import { apiRequest } from "@/lib/query-client";
import {
  Spacing,
  BorderRadius,
  FontFamily,
  withOpacity,
} from "@/constants/theme";
import type { ReminderMutes } from "@shared/types/reminders";
import { QUERY_KEYS } from "@/lib/query-keys";
import { dietaryProfileQueryOptions } from "@/hooks/useDietaryProfile";
import { showRemindersLoading } from "./CoachRemindersScreen-utils";

interface ReminderToggleConfig {
  key: keyof ReminderMutes;
  label: string;
  description: string;
}

const READ_ERROR_MESSAGE = "Couldn't load your reminder settings.";

const REMINDER_TYPES: ReminderToggleConfig[] = [
  {
    key: "meal-log",
    label: "Meal logging nudges",
    description:
      "A reminder in your Coach chat from noon, when you haven't logged anything yet today",
  },
  {
    key: "commitment",
    label: "Commitment follow-ups",
    description:
      "A notification when a goal you told the Coach about is due for review",
  },
  {
    key: "daily-checkin",
    label: "Daily check-in",
    description: "A morning look at your calorie progress, in your Coach chat",
  },
  {
    key: "pantry-expiring",
    label: "Expiring food",
    description:
      "A notification when something in your pantry expires within a day, at most once a day",
  },
];

function useReminderMutes() {
  return useQuery({
    ...dietaryProfileQueryOptions,
    // The server answers `null` for a user with no profile row yet.
    select: (profile) => ({
      reminderMutes: (profile?.reminderMutes ?? {}) as ReminderMutes,
    }),
    // Intentionally NO meta.silentError here: this query shares
    // QUERY_KEYS.dietaryProfile with RecipeChatScreen and useDietaryProfileForm,
    // which render no error UI and rely on the global toast. In TanStack v5 meta
    // lives on the shared cache entry, so opting out here would suppress their
    // backstop (mount-order-dependent). The inline error/retry below is this
    // screen's surface; a duplicate global toast is the accepted tradeoff.
  });
}

function useUpdateReminderMute() {
  const queryClient = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: async (mutes: Partial<ReminderMutes>) => {
      const res = await apiRequest("PATCH", "/api/reminders/mutes", mutes);
      return res.json() as Promise<{ reminderMutes: ReminderMutes }>;
    },
    // Invalidate rather than setQueryData — avoids corrupting the full profile
    // cache when it is cold (old === undefined), which would drop non-mutes
    // fields read by other hooks on the same key. Returned, so the mutation
    // stays pending until the refetch lands and the switch keeps showing the
    // chosen value meanwhile (it snapped back to the old one before).
    onSuccess: () =>
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.dietaryProfile,
      }),
    onError: () => {
      // Surface mutation failures here so a failed toggle does not silently
      // leave the UI showing the wrong state.
      toast.error("Couldn't update your reminder settings. Please try again.");
    },
    // The onError above already toasts on failure — the global net would
    // double it.
    meta: { silentError: true },
  });
}

/** Shown while this phone blocks the app's notifications. */
function NotificationsOffNotice() {
  const { theme } = useTheme();
  const toast = useToast();
  const { state, turnOn } = useNotificationPermission();

  const handlePress = useCallback(async () => {
    if (await turnOn()) toast.success("Notifications are on");
  }, [turnOn, toast]);

  if (state !== "off") return null;
  return (
    <View
      style={[
        styles.card,
        styles.notice,
        { backgroundColor: theme.backgroundSecondary },
      ]}
    >
      <ThemedText accessibilityRole="header" style={styles.noticeTitle}>
        Notifications are off on this phone
      </ThemedText>
      <ThemedText style={[styles.subtitle, { color: theme.textSecondary }]}>
        Turn them on to be told about goal follow-ups, expiring food and your
        weekly report when the app is closed.
      </ThemedText>
      <Button size="compact" onSecondary onPress={() => void handlePress()}>
        Turn on notifications
      </Button>
    </View>
  );
}

export default function CoachRemindersScreen() {
  const { theme } = useTheme();
  const bottomBudget = useBottomBudget();
  const headerInset = useHeaderContentInset(Spacing.lg);
  const { data, isLoading, isError, refetch } = useReminderMutes();
  const {
    mutate: updateMute,
    isPending: isUpdatingMute,
    variables: pendingMutes,
  } = useUpdateReminderMute();

  const handleToggle = useCallback(
    (key: keyof ReminderMutes, currentlyMuted: boolean) => {
      updateMute({ [key]: !currentlyMuted });
    },
    [updateMute],
  );

  // The error text carries an Android live region; announce it on iOS too so
  // the read-failure state is not silent for VoiceOver users. Gated to the
  // false→true transition (deps [isError]) to avoid re-announcing on refetch.
  useEffect(() => {
    if (isError && Platform.OS === "ios") {
      AccessibilityInfo.announceForAccessibility(READ_ERROR_MESSAGE);
    }
  }, [isError]);

  const showLoading = showRemindersLoading({ data, isLoading, isError });

  // While a change is saving, show the chosen value; a failed save clears
  // `variables`, so the switch goes back to the server copy.
  const mutes: ReminderMutes = {
    ...(data?.reminderMutes ?? {}),
    ...(isUpdatingMute ? pendingMutes : undefined),
  };

  return (
    <ScrollView
      style={{ backgroundColor: theme.backgroundDefault }}
      contentContainerStyle={[
        styles.container,
        { paddingTop: headerInset, paddingBottom: bottomBudget + Spacing.lg },
      ]}
    >
      <ThemedText style={[styles.subtitle, { color: theme.textSecondary }]}>
        {"Turn off categories you don't want the Coach to remind you about."}
      </ThemedText>

      <NotificationsOffNotice />

      {showLoading ? (
        // Not switches that all read "on" before the settings are known —
        // including a first fetch paused offline.
        <ActivityIndicator
          style={styles.loading}
          color={theme.textSecondary}
          accessibilityLabel="Loading reminder settings"
        />
      ) : isError ? (
        <View style={styles.errorContainer}>
          <ThemedText
            style={[styles.errorText, { color: theme.textSecondary }]}
            accessibilityLiveRegion="assertive"
          >
            {READ_ERROR_MESSAGE}
          </ThemedText>
          <Pressable
            onPress={() => void refetch()}
            accessibilityRole="button"
            accessibilityLabel="Retry loading reminder settings"
            style={styles.textLink}
          >
            <ThemedText style={[styles.retryText, { color: theme.link }]}>
              Retry
            </ThemedText>
          </Pressable>
        </View>
      ) : (
        <View
          style={[styles.card, { backgroundColor: theme.backgroundSecondary }]}
        >
          {REMINDER_TYPES.map((item, index) => {
            const isMuted = !!mutes[item.key];
            const isEnabled = !isMuted;
            const isLast = index === REMINDER_TYPES.length - 1;

            return (
              <View key={item.key}>
                <View style={styles.row}>
                  <Toggle
                    label={item.label}
                    hint={item.description}
                    value={isEnabled}
                    onChange={() => handleToggle(item.key, isMuted)}
                    busy={isUpdatingMute}
                  />
                </View>
                {!isLast && (
                  <View
                    style={[
                      styles.divider,
                      {
                        backgroundColor: withOpacity(theme.textSecondary, 0.12),
                      },
                    ]}
                  />
                )}
              </View>
            );
          })}
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  loading: { paddingVertical: Spacing.xl },
  // ≥44pt tap target for a text link (no hitSlop; see touch-targets tests).
  textLink: {
    minWidth: 44,
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  container: {
    padding: Spacing.lg,
    gap: Spacing.md,
  },
  subtitle: {
    fontSize: 14,
    lineHeight: 20,
  },
  errorContainer: {
    paddingVertical: Spacing.md,
    alignItems: "center",
    gap: Spacing.xs,
  },
  errorText: {
    fontSize: 13,
  },
  retryText: {
    fontFamily: FontFamily.medium,
    fontSize: 13,
  },
  card: {
    borderRadius: BorderRadius.lg,
    overflow: "hidden",
  },
  notice: { padding: Spacing.md, gap: Spacing.sm },
  noticeTitle: { fontFamily: FontFamily.medium, fontSize: 16 },
  row: { padding: Spacing.md },
  divider: {
    height: StyleSheet.hairlineWidth,
    marginHorizontal: Spacing.md,
  },
});
