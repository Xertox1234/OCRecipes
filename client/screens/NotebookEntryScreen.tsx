import React, { useState, useCallback, useRef } from "react";
import {
  ActivityIndicator,
  View,
  Pressable,
  ScrollView,
  Alert,
  StyleSheet,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  AccessibilityInfo,
} from "react-native";
import * as Haptics from "expo-haptics";
import { FocusTextInput } from "@/components/FocusTextInput";
import { InlineMicButton } from "@/components/InlineMicButton";
import { useAppendVoiceInput } from "@/hooks/useAppendVoiceInput";
import { FieldCounter } from "@/components/FieldCounter";
import { InlineError } from "@/components/InlineError";
import { useHaptics } from "@/hooks/useHaptics";
import { useFieldValidation } from "@/hooks/useFieldValidation";
import { focusFirstInvalid } from "@/lib/field-validation";
import { toLocalDateString } from "@shared/lib/date";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  useNavigation,
  usePreventRemove,
  useRoute,
} from "@react-navigation/native";
import { useConfirmationModal } from "@/components/ConfirmationModal";
import type { RouteProp } from "@react-navigation/native";
import { SelectableTile } from "@/components/SelectableTile";
import { useTheme } from "@/hooks/useTheme";
import { useKeyboardPush } from "@/lib/page-place";
import { useToast } from "@/context/ToastContext";
import {
  useNotebookEntries,
  useCreateNotebookEntry,
  useUpdateNotebookEntry,
  type NotebookEntry,
} from "@/hooks/useNotebook";
import { Feather } from "@expo/vector-icons";
import { ThemedText } from "@/components/ThemedText";
import { isPausedWithoutData } from "@/components/empty-state-utils";
import { Spacing, BorderRadius, FontFamily } from "@/constants/theme";
import {
  addDaysToISO,
  formatFollowUpDate,
} from "@/components/coach/notebook-date-utils";
import { useNotebookNotifications } from "@/hooks/useNotebookNotifications";
import { USER_NOTE_TYPES } from "@shared/schemas/coach-notebook";
import type { RootStackParamList } from "@/navigation/RootStackNavigator";
import type { NotebookEntryNavigationProp } from "@/types/navigation";
import { safeGoBack } from "@/navigation/safeGoBack";

type RouteProps = RouteProp<RootStackParamList, "NotebookEntry">;

const NOTE_MAX_LENGTH = 500;

/** The stored follow-up instant as the form's local YYYY-MM-DD, or null. */
function followUpToLocalDate(value: string | Date): string;
function followUpToLocalDate(
  value: string | Date | null | undefined,
): string | null;
function followUpToLocalDate(value: string | Date | null | undefined) {
  return value ? toLocalDateString(new Date(value)) : null;
}

const QUICK_DATES = [
  { label: "Tomorrow", days: 1 },
  { label: "In 3 days", days: 3 },
  { label: "Next week", days: 7 },
];

const TYPE_LABELS: Record<string, string> = {
  commitment: "Commitment",
  insight: "Insight",
  goal: "Goal",
  preference: "Preference",
  coaching_strategy: "Strategy",
  motivation: "Motivation",
  emotional_context: "Emotional",
  conversation_summary: "Summary",
};

// The status change or entry is already saved when this shows; the
// reminder step may have partly run, so the copy stays tentative.
const REMINDER_NOT_UPDATED =
  "Entry saved, but its reminder may not have updated.";

export default function NotebookEntryScreen() {
  const { theme } = useTheme();
  const keyboardPush = useKeyboardPush();
  const toast = useToast();
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<NotebookEntryNavigationProp>();
  const goBack = useCallback(
    () =>
      safeGoBack(navigation, () =>
        navigation.reset({
          index: 0,
          routes: [{ name: "Main", params: { screen: "CoachTab" } }],
        }),
      ),
    [navigation],
  );
  const route = useRoute<RouteProps>();
  const entryId = route.params?.entryId;
  // `entryId` is omitted (undefined) for the in-app "new entry" flow; a deep
  // link / notification always provides a value (a non-numeric one coerces to 0
  // via linking's parseIntOrZero). "Create" is specifically the omitted case —
  // NOT any falsy id — otherwise a malformed deep link silently opens a blank
  // create form and saving spawns a duplicate entry.
  const isCreate = entryId === undefined;

  const {
    data: allEntries = [],
    isLoading,
    isError,
    fetchStatus,
    refetch,
  } = useNotebookEntries();
  const entry: NotebookEntry | undefined = allEntries.find(
    (e) => e.id === entryId,
  );

  // A new note is one of the three kinds a user can hold; "insight" was the
  // old default and is one of Coach's own (audit 2026-11-24, M8).
  const [type, setType] = useState(entry?.type ?? "preference");
  // The three, plus this note's own kind when Coach wrote it as another: it
  // stays shown and selected, and the user can move it to one of the three.
  const typeOptions: readonly string[] =
    entry && !(USER_NOTE_TYPES as readonly string[]).includes(entry.type)
      ? [...USER_NOTE_TYPES, entry.type]
      : USER_NOTE_TYPES;
  // Save stays pressable with an empty note; pressing it names the field
  // (form-fields spec §5.1).
  const contentField = useFieldValidation(
    (value) => (value.trim() === "" ? "Write something to save." : null),
    entry?.content ?? "",
  );
  // Destructured, never read as `contentField.ref` in render: React Compiler
  // treats an object read through `.ref` as a ref and skips the component.
  const { ref: contentRef } = contentField;
  const content = contentField.value;
  const setContent = contentField.setValue;
  const haptics = useHaptics();
  const [contentFocused, setContentFocused] = useState(false);

  // Voice input appends to the note as it stood when the mic was tapped.
  const {
    isListening,
    volume,
    onPress: handleVoicePress,
    release: releaseVoice,
  } = useAppendVoiceInput({
    text: content,
    setText: setContent,
    maxLength: NOTE_MAX_LENGTH,
  });
  const [followUpDate, setFollowUpDate] = useState<string | null>(
    followUpToLocalDate(entry?.followUpDate),
  );
  // From the press handlers, not an effect on the date: an effect would also
  // speak when the entry loads. The date text has no live region, so this
  // announces on both platforms.
  const changeFollowUp = (next: string | null) => {
    setFollowUpDate(next);
    AccessibilityInfo.announceForAccessibility(
      next
        ? `Follow-up date: ${formatFollowUpDate(next)}`
        : "Follow-up date cleared.",
    );
  };

  // Re-seed the form when entry?.id changes (adjusted during render, not in an
  // effect). Keyed on entry?.id (not entryId) so a cold deep-link populates
  // once the entry actually loads — entryId is set at mount but entry resolves
  // later. A same-id background refetch keeps the id stable, so in-progress
  // edits are not clobbered. The initial value matches the useState seeds
  // above, so mount itself changes nothing.
  const [seededEntryId, setSeededEntryId] = useState(entry?.id);
  if (entry?.id !== seededEntryId) {
    setSeededEntryId(entry?.id);
    if (entry) {
      setType(entry.type);
      setContent(entry.content);
      setFollowUpDate(followUpToLocalDate(entry.followUpDate));
    }
  }

  const createEntry = useCreateNotebookEntry();
  const updateEntry = useUpdateNotebookEntry();
  const isSaving = createEntry.isPending || updateEntry.isPending;
  const { scheduleCommitmentReminder, cancelCommitmentReminder } =
    useNotebookNotifications();

  // Nothing is edited until there is a note to compare against: while it is
  // still loading, a blank form used to count as changed (Save enabled, and
  // "Discard changes?" on Back).
  const isDirty = isCreate
    ? content.trim().length > 0
    : entry !== undefined &&
      (content !== entry.content ||
        type !== entry.type ||
        followUpDate !== followUpToLocalDate(entry.followUpDate));

  // Disabled only while saving, or when an edit changed nothing. An empty
  // note is a press that says what's missing.
  const canSave = !isSaving && (isDirty || content.trim().length === 0);

  // Back, a swipe or Android's back button used to drop a typed note without
  // a word. Leaving with unsaved changes now asks first; leaving after a save
  // or a status change (`leave`) goes straight out.
  const { confirm, ConfirmationModal, behindContentA11yProps } =
    useConfirmationModal();
  const leavingRef = useRef(false);
  const leave = useCallback(() => {
    leavingRef.current = true;
    goBack();
  }, [goBack]);
  usePreventRemove(isDirty, (e) => {
    const proceed = () => navigation.dispatch(e.data.action);
    if (leavingRef.current || !isDirty) {
      proceed();
      return;
    }
    // The sheet rises from the bottom; an open keyboard would cover it.
    Keyboard.dismiss();
    confirm({
      title: "Discard changes?",
      message: "Your note hasn't been saved.",
      confirmLabel: "Discard",
      cancelLabel: "Keep editing",
      destructive: true,
      onConfirm: proceed,
    });
  });

  const handleSave = useCallback(async () => {
    releaseVoice();
    if (!focusFirstInvalid([contentField])) {
      haptics.notification(Haptics.NotificationFeedbackType.Error);
      return;
    }
    let savedEntry: NotebookEntry | undefined;
    try {
      if (isCreate) {
        savedEntry = await createEntry.mutateAsync({
          type,
          content: content.trim(),
          followUpDate,
        });
      } else if (entryId) {
        savedEntry = await updateEntry.mutateAsync({
          id: entryId,
          type,
          content: content.trim(),
          followUpDate,
        });
      }
    } catch {
      // Surface the failure and keep the user on the screen to retry —
      // do NOT navigate away on a failed save.
      toast.error("Couldn't save the entry. Please try again.");
      return;
    }
    if (savedEntry && savedEntry.type === "commitment") {
      // The entry is already saved: a reminder failure must not keep the
      // user on the form, where Save again would create a duplicate.
      try {
        if (savedEntry.followUpDate) {
          await scheduleCommitmentReminder(
            savedEntry.id,
            savedEntry.content,
            followUpToLocalDate(savedEntry.followUpDate),
          );
        } else {
          await cancelCommitmentReminder(savedEntry.id);
        }
      } catch {
        toast.error(REMINDER_NOT_UPDATED);
      }
    }
    leave();
  }, [
    contentField,
    haptics,
    isCreate,
    entryId,
    type,
    content,
    followUpDate,
    createEntry,
    updateEntry,
    scheduleCommitmentReminder,
    cancelCommitmentReminder,
    leave,
    toast,
    releaseVoice,
  ]);

  // Confirm, set the status, drop the entry's reminder, leave. A failed status
  // change stays on the form; a failed reminder cancel only warns.
  const confirmStatusChange = useCallback(
    (opts: {
      title: string;
      message: string;
      action: string;
      status: "completed" | "archived";
      failure: string;
    }) => {
      if (!entryId) return;
      Alert.alert(opts.title, opts.message, [
        { text: "Cancel", style: "cancel" },
        {
          text: opts.action,
          onPress: () => {
            void (async () => {
              try {
                await updateEntry.mutateAsync({
                  id: entryId,
                  status: opts.status,
                });
              } catch {
                toast.error(opts.failure);
                return;
              }
              try {
                await cancelCommitmentReminder(entryId);
              } catch {
                toast.error(REMINDER_NOT_UPDATED);
              }
              leave();
            })();
          },
        },
      ]);
    },
    [entryId, updateEntry, cancelCommitmentReminder, leave, toast],
  );

  const handleMarkComplete = useCallback(
    () =>
      confirmStatusChange({
        title: "Mark complete",
        message: "Mark this entry as completed?",
        action: "Complete",
        status: "completed",
        failure: "Couldn't update the entry. Please try again.",
      }),
    [confirmStatusChange],
  );

  const handleArchive = useCallback(
    () =>
      confirmStatusChange({
        title: "Archive entry",
        message: "Move this entry to archive?",
        action: "Archive",
        status: "archived",
        failure: "Couldn't archive the entry. Please try again.",
      }),
    [confirmStatusChange],
  );

  const sourceLabel = isCreate
    ? "Added by you"
    : entry?.sourceConversationId
      ? "Extracted by Coach"
      : "Added by you";

  // A non-create entry whose id doesn't resolve once loading settles is either
  // a genuine not-found (deleted, or a malformed link coerced to 0) or a failed
  // load — distinguish them (isError before empty) so a network failure is not
  // mislabeled "deleted", and offer Retry. Gate on !isLoading so a still-loading
  // state isn't mislabeled either.
  // Opened before the list has loaded (a cold open from a reminder): say so,
  // instead of a blank form that would be overwritten when the note arrives.
  if (!isCreate && isLoading && !entry) {
    return (
      <View
        accessibilityViewIsModal
        accessible
        accessibilityRole="progressbar"
        accessibilityLabel="Loading this note"
        style={[
          styles.notFound,
          {
            backgroundColor: theme.backgroundDefault,
            paddingTop: insets.top + Spacing.xl,
            paddingBottom: insets.bottom + Spacing.xl,
          },
        ]}
      >
        <ActivityIndicator color={theme.link} />
      </View>
    );
  }

  if (!isCreate && !isLoading && !entry) {
    return (
      <View
        accessibilityViewIsModal
        style={[
          styles.notFound,
          {
            backgroundColor: theme.backgroundDefault,
            paddingTop: insets.top + Spacing.xl,
            paddingBottom: insets.bottom + Spacing.xl,
          },
        ]}
      >
        <ThemedText
          type="body"
          style={[styles.notFoundText, { color: theme.textSecondary }]}
        >
          {isError
            ? "Couldn't load this entry. Check your connection and try again."
            : isPausedWithoutData(fetchStatus, allEntries.length > 0)
              ? "You're offline. This entry will load when you're back online."
              : "This entry couldn't be found. It may have been deleted."}
        </ThemedText>
        {isError ? (
          <Pressable
            onPress={() => void refetch()}
            hitSlop={12}
            accessibilityRole="button"
            accessibilityLabel="Retry loading the entry"
          >
            <ThemedText type="small" style={{ color: theme.link }}>
              Retry
            </ThemedText>
          </Pressable>
        ) : null}
        <Pressable
          onPress={goBack}
          hitSlop={12}
          accessibilityRole="button"
          accessibilityLabel="Go back"
        >
          <ThemedText type="small" style={{ color: theme.link }}>
            ← Back
          </ThemedText>
        </Pressable>
      </View>
    );
  }

  return (
    <KeyboardAvoidingView
      accessibilityViewIsModal
      style={{ flex: 1 }}
      behavior={Platform.OS === "ios" ? "padding" : "height"}
      keyboardVerticalOffset={keyboardPush}
    >
      <ScrollView
        {...behindContentA11yProps}
        style={[styles.container, { backgroundColor: theme.backgroundDefault }]}
        contentContainerStyle={{
          paddingTop: insets.top + Spacing.md,
          paddingBottom: insets.bottom + Spacing.xl,
          paddingHorizontal: Spacing.md,
        }}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.headerRow}>
          <Pressable
            onPress={goBack}
            style={styles.headerAction}
            accessibilityRole="button"
            accessibilityLabel="Go back"
          >
            <ThemedText type="small" style={{ color: theme.link }}>
              ← Back
            </ThemedText>
          </Pressable>
          <ThemedText type="h4">
            {isCreate ? "New entry" : "Edit entry"}
          </ThemedText>
          <Pressable
            onPress={handleSave}
            disabled={!canSave}
            style={[
              styles.saveBtn,
              {
                backgroundColor: theme.text,
                opacity: canSave ? 1 : 0.4,
              },
            ]}
            accessibilityRole="button"
            accessibilityLabel="Save entry"
            accessibilityState={{ disabled: !canSave }}
          >
            <ThemedText
              type="small"
              style={[styles.saveBtnText, { color: theme.backgroundRoot }]}
            >
              {isSaving ? "Saving…" : "Save"}
            </ThemedText>
          </Pressable>
        </View>

        <View style={styles.section}>
          <ThemedText
            type="caption"
            style={[styles.label, { color: theme.textSecondary }]}
          >
            TYPE
          </ThemedText>
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            <View role="radiogroup" style={styles.typeRow}>
              {typeOptions.map((t) => (
                <SelectableTile
                  key={t}
                  shape="chip"
                  onPress={() => setType(t)}
                  style={styles.typeTarget}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: type === t }}
                  accessibilityLabel={TYPE_LABELS[t] ?? t}
                >
                  <View
                    style={[
                      styles.typeChip,
                      {
                        backgroundColor:
                          type === t
                            ? theme.accentSolid
                            : theme.backgroundSecondary,
                      },
                    ]}
                  >
                    <ThemedText
                      type="caption"
                      style={[
                        styles.typeChipText,
                        {
                          color:
                            type === t ? theme.onAccent : theme.textSecondary,
                        },
                      ]}
                    >
                      {TYPE_LABELS[t] ?? t}
                    </ThemedText>
                  </View>
                </SelectableTile>
              ))}
            </View>
          </ScrollView>
        </View>

        <View style={styles.section}>
          <FocusTextInput
            label="Note"
            style={[
              styles.contentInput,
              { backgroundColor: theme.backgroundSecondary, color: theme.text },
            ]}
            ref={contentRef}
            value={content}
            onChangeText={contentField.onChangeText}
            multiline
            maxLength={NOTE_MAX_LENGTH}
            onFocus={() => setContentFocused(true)}
            onBlur={() => {
              setContentFocused(false);
              contentField.onBlur();
            }}
            placeholder="e.g. Oat milk keeps my morning smoothie lighter"
            placeholderTextColor={theme.textSecondary}
          />
          <FieldCounter
            length={content.length}
            max={NOTE_MAX_LENGTH}
            visible={contentFocused}
            style={styles.charCount}
          />
          <InlineError
            message={contentField.error}
            shakeKey={contentField.shakeKey}
          />
          <View style={styles.micRow}>
            <InlineMicButton
              isListening={isListening}
              volume={volume}
              onPress={handleVoicePress}
              disabled={isSaving}
            />
          </View>
        </View>

        {type === "commitment" && (
          <View style={styles.section}>
            <ThemedText
              type="caption"
              style={[styles.label, { color: theme.textSecondary }]}
            >
              FOLLOW-UP DATE
            </ThemedText>
            <View style={styles.dateRow}>
              <Pressable
                onPress={() => changeFollowUp(addDaysToISO(followUpDate, -1))}
                disabled={!followUpDate}
                style={[
                  styles.dateStep,
                  {
                    backgroundColor: theme.backgroundSecondary,
                    opacity: followUpDate ? 1 : 0.4,
                  },
                ]}
                accessibilityRole="button"
                accessibilityLabel="Earlier by one day"
                accessibilityState={{ disabled: !followUpDate }}
              >
                <Feather
                  name="chevron-left"
                  size={20}
                  color={theme.text}
                  accessible={false}
                />
              </Pressable>
              <ThemedText
                type="body"
                style={styles.dateValue}
                accessibilityLabel={`Follow-up date: ${formatFollowUpDate(followUpDate)}`}
              >
                {formatFollowUpDate(followUpDate)}
              </ThemedText>
              <Pressable
                onPress={() => changeFollowUp(addDaysToISO(followUpDate, 1))}
                style={[
                  styles.dateStep,
                  { backgroundColor: theme.backgroundSecondary },
                ]}
                accessibilityRole="button"
                accessibilityLabel="Later by one day"
              >
                <Feather
                  name="chevron-right"
                  size={20}
                  color={theme.text}
                  accessible={false}
                />
              </Pressable>
            </View>
            <View style={styles.dateQuickRow}>
              {QUICK_DATES.map((q) => (
                <Pressable
                  key={q.label}
                  onPress={() => changeFollowUp(addDaysToISO(null, q.days))}
                  style={[
                    styles.quickChip,
                    { backgroundColor: theme.backgroundSecondary },
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel={`Set follow-up to ${q.label}`}
                >
                  <ThemedText type="caption" style={{ color: theme.text }}>
                    {q.label}
                  </ThemedText>
                </Pressable>
              ))}
              {followUpDate ? (
                <Pressable
                  onPress={() => changeFollowUp(null)}
                  style={styles.quickChip}
                  accessibilityRole="button"
                  accessibilityLabel="Clear follow-up date"
                >
                  <ThemedText type="caption" style={{ color: theme.link }}>
                    Clear
                  </ThemedText>
                </Pressable>
              ) : null}
            </View>
          </View>
        )}

        <View style={styles.section}>
          <ThemedText
            type="caption"
            style={[styles.label, { color: theme.textSecondary }]}
          >
            SOURCE
          </ThemedText>
          <ThemedText type="small" style={{ color: theme.textSecondary }}>
            {sourceLabel}
          </ThemedText>
        </View>

        {!isCreate && entry?.status === "active" && (
          <View style={styles.actionRow}>
            {(entry.type === "commitment" || entry.type === "goal") && (
              <Pressable
                style={[styles.actionBtn, { backgroundColor: theme.text }]}
                onPress={handleMarkComplete}
                accessibilityRole="button"
                accessibilityLabel="Mark complete"
              >
                <ThemedText
                  type="small"
                  style={[
                    styles.actionBtnText,
                    { color: theme.backgroundRoot },
                  ]}
                >
                  Mark Complete
                </ThemedText>
              </Pressable>
            )}
            <Pressable
              style={[
                styles.actionBtn,
                { backgroundColor: theme.backgroundSecondary },
              ]}
              onPress={handleArchive}
              accessibilityRole="button"
              accessibilityLabel="Archive entry"
            >
              <ThemedText
                type="small"
                style={[styles.actionBtnText, { color: theme.textSecondary }]}
              >
                Archive
              </ThemedText>
            </Pressable>
          </View>
        )}
      </ScrollView>
      <ConfirmationModal />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  micRow: {
    alignItems: "flex-end",
    justifyContent: "center",
    minHeight: 44,
    paddingHorizontal: Spacing.sm,
    marginTop: Spacing.sm,
  },
  container: { flex: 1 },
  notFound: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: Spacing.lg,
    paddingHorizontal: Spacing.xl,
  },
  notFoundText: { textAlign: "center" },
  headerRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: Spacing.lg,
  },
  headerAction: { minHeight: 44, justifyContent: "center" },
  saveBtn: {
    minHeight: 44,
    minWidth: 64,
    paddingHorizontal: Spacing.md,
    borderRadius: BorderRadius.full,
    alignItems: "center",
    justifyContent: "center",
  },
  saveBtnText: { fontFamily: FontFamily.semiBold },
  section: { marginBottom: Spacing.lg },
  label: {
    fontFamily: FontFamily.semiBold,
    letterSpacing: 0.5,
    marginBottom: Spacing.xs,
  },
  typeRow: { flexDirection: "row", gap: Spacing.xs },
  // A real 44pt target around the unchanged pill: hitSlop cannot reach past
  // the horizontal ScrollView's own bounds.
  typeTarget: { minHeight: 44, justifyContent: "center" },
  typeChip: {
    paddingHorizontal: Spacing.sm,
    paddingVertical: 6,
    borderRadius: BorderRadius.full,
  },
  typeChipText: { fontFamily: FontFamily.semiBold },
  contentInput: {
    borderRadius: BorderRadius.md,
    padding: Spacing.md,
    fontSize: 14,
    lineHeight: 20,
    minHeight: 100,
    textAlignVertical: "top",
  },
  charCount: { marginTop: 4 },
  dateRow: { flexDirection: "row", alignItems: "center", gap: Spacing.sm },
  dateStep: {
    width: 44,
    height: 44,
    borderRadius: BorderRadius.md,
    alignItems: "center",
    justifyContent: "center",
  },
  dateValue: { flex: 1, textAlign: "center" },
  dateQuickRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: Spacing.xs,
    marginTop: Spacing.sm,
  },
  quickChip: {
    minHeight: 44,
    paddingHorizontal: Spacing.md,
    borderRadius: BorderRadius.full,
    justifyContent: "center",
  },
  actionRow: { flexDirection: "row", gap: Spacing.sm, marginTop: Spacing.md },
  actionBtn: {
    flex: 1,
    padding: Spacing.md,
    borderRadius: BorderRadius.md,
    alignItems: "center",
  },
  actionBtnText: { fontFamily: FontFamily.semiBold },
});
