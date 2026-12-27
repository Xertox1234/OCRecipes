import React, {
  ComponentProps,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  StyleSheet,
  View,
  Pressable,
  Platform,
  Alert,
  Linking,
  Share,
} from "react-native";
import { useBottomTabBarHeight } from "@react-navigation/bottom-tabs";
import { useNavigation } from "@react-navigation/native";
import { Feather } from "@expo/vector-icons";
import * as Application from "expo-application";
import * as Clipboard from "expo-clipboard";
import * as Updates from "expo-updates";

import { ThemedText } from "@/components/ThemedText";
import { Card } from "@/components/Card";
import { ScreenScrollView } from "@/components/ScreenScrollView";
import { UpgradeModal } from "@/components/UpgradeModal";
import { DeleteAccountModal } from "@/components/DeleteAccountModal";
import { ChangeEmailModal } from "@/components/ChangeEmailModal";
import { useConfirmationModal } from "@/components/ConfirmationModal";
import { useHealthConsent } from "@/hooks/useHealthConsent";
import {
  COACH_NOTES_AT_WITHDRAWAL_PROMPT,
  WITHDRAW_HEALTH_CONSENT_PROMPT,
  type CoachNotesChoice,
} from "@/lib/health-consent";
import { useDayNotes } from "@/hooks/useDayNotes";
import { useDeleteCoachChat } from "@/hooks/useDeleteCoachChat";
import { useNotebookEntries } from "@/hooks/useNotebook";
import { usePremiumFeature } from "@/hooks/usePremiumFeatures";
import { useRefreshOnFocus } from "@/hooks/useRefreshOnFocus";
import { AI_SHARING_OFF_PROMPT } from "@shared/lib/ai-sharing";
import { useAiSharing } from "@/hooks/useAiSharing";
import { openAiSharing } from "@/navigation/openAiSharing";
import { useTheme } from "@/hooks/useTheme";
import { useHaptics } from "@/hooks/useHaptics";
import { useAuthContext } from "@/context/AuthContext";
import { usePremiumContext } from "@/context/PremiumContext";
import { useToast } from "@/context/ToastContext";
import { useMeasurementUnit } from "@/hooks/useMeasurementUnit";
import { useSignInMethods } from "@/hooks/useSignInMethods";
import type { DeleteAccountProof } from "@/hooks/useAuth";
import type { SecondFactorInput } from "@shared/types/auth";
import { apiRequest } from "@/lib/query-client";
import { ApiError } from "@/lib/api-error";
import { ErrorCode } from "@shared/constants/error-codes";
import { logger } from "@/lib/logger";
import { isInternalBuild } from "@/lib/internal-build";
import {
  INITIAL_TAP_STATE,
  countUnlockTap,
  isKitGalleryUnlocked,
  setKitGalleryUnlocked,
} from "@/lib/kit-gallery-unlock";
import {
  Spacing,
  BorderRadius,
  withOpacity,
  FontFamily,
} from "@/constants/theme";
import {
  DATA_SOURCES_URL,
  HEALTH_PRIVACY_POLICY_URL,
  PRIVACY_POLICY_URL,
  TERMS_URL,
} from "@/constants/legal";
import { formatBuildInfo, toCreatedAtIso } from "./settings-version-utils";
import { clearImportBrowserData } from "../../modules/webview-site-data";
import type { MeasurementUnit } from "@shared/lib/units";
import type { ProfileScreenNavigationProp } from "@/types/navigation";

const MEASUREMENT_UNIT_OPTIONS: { value: MeasurementUnit; label: string }[] = [
  { value: "metric", label: "Metric (kg)" },
  { value: "imperial", label: "Imperial (lbs)" },
];

type FeatherIconName = ComponentProps<typeof Feather>["name"];

interface SettingsItemConfig {
  id: string;
  icon: FeatherIconName;
  label: string;
  subtitle?: string;
  danger?: boolean;
  iosOnly?: boolean;
  /** Shown only in a development build (`__DEV__`). */
  devOnly?: boolean;
  /**
   * Shown in development and preview builds. A store build shows it only
   * after the hidden unlock (seven taps on the version block).
   */
  internalOnly?: boolean;
}

const SETTINGS_ITEMS: SettingsItemConfig[] = [
  { id: "editProfile", icon: "edit-2", label: "Edit Profile" },
  { id: "tasteProfile", icon: "star", label: "Taste Profile" },
  { id: "goals", icon: "target", label: "Nutrition Goals" },
  { id: "coachReminders", icon: "bell", label: "Coach Reminders" },
  {
    id: "coachKnows",
    icon: "book-open",
    label: "What Coach knows",
    subtitle: "Its notes about you and your past days",
  },
  {
    id: "deleteCoachChat",
    icon: "message-square",
    label: "Delete Coach chat",
    subtitle: "Every message, for good. Its notes stay",
  },
  { id: "subscription", icon: "credit-card", label: "Subscription" },
  { id: "signInMethods", icon: "key", label: "Sign-in methods" },
  { id: "changeEmail", icon: "mail", label: "Change Email" },
  { id: "exportData", icon: "download", label: "Export My Data" },
  {
    id: "clearSiteData",
    icon: "globe",
    label: "Clear site data",
    subtitle: "Sign-ins to recipe sites made in OCRecipes",
  },
  {
    id: "aiSharing",
    icon: "cpu",
    label: "AI features",
    subtitle: "Who receives your data, and turning it on or off",
  },
  {
    id: "aiSends",
    icon: "upload",
    label: "What was sent to AI",
    subtitle: "A list of the last 90 days",
  },
  {
    id: "withdrawHealthConsent",
    icon: "shield-off",
    label: "Withdraw health-data consent",
    subtitle: "Removes your allergies, conditions and body details",
  },
  { id: "signout", icon: "log-out", label: "Sign Out" },
  {
    id: "deleteAccount",
    icon: "trash-2",
    label: "Delete Account",
    danger: true,
  },
  // Last, so it moves no other row: the E2E flows run a development build
  // and tap "Sign Out" where it has always been.
  {
    id: "realtimeVoiceTest",
    icon: "mic",
    label: "Realtime voice test",
    subtitle: "Development builds only",
    devOnly: true,
  },
  {
    id: "cardResults",
    icon: "image",
    label: "Card results",
    subtitle: "Development builds only",
    devOnly: true,
  },
  {
    id: "kitGallery",
    icon: "grid",
    label: "Kit gallery",
    subtitle: "Design kit preview",
    internalOnly: true,
  },
];

export default function SettingsScreen() {
  const { theme } = useTheme();
  const haptics = useHaptics();
  const toast = useToast();
  const [kitUnlocked, setKitUnlocked] = useState(false);
  const unlockTaps = useRef(INITIAL_TAP_STATE);

  useEffect(() => {
    let live = true;
    void isKitGalleryUnlocked().then((on) => {
      if (live) setKitUnlocked(on);
    });
    return () => {
      live = false;
    };
  }, []);
  const tabBarHeight = useBottomTabBarHeight();
  const navigation = useNavigation<ProfileScreenNavigationProp>();
  const { logout, deleteAccount, changeEmail, user, updateUser, checkAuth } =
    useAuthContext();
  const { consented: healthConsented, withdraw: withdrawHealthConsent } =
    useHealthConsent();
  const { status: aiSharingStatus, answer: answerAiSharing } = useAiSharing();
  const { isPremium } = usePremiumContext();
  const measurementUnit = useMeasurementUnit();

  const [showUpgradeModal, setShowUpgradeModal] = useState(false);
  const [showDeleteAccountModal, setShowDeleteAccountModal] = useState(false);
  const {
    methods: signInMethods,
    mfaEnabled,
    isError: signInMethodsError,
    refetch: refetchSignInMethods,
  } = useSignInMethods();
  const [showChangeEmailModal, setShowChangeEmailModal] = useState(false);
  const { confirm, ConfirmationModal, behindContentA11yProps, isOpen } =
    useConfirmationModal();
  const [isExporting, setIsExporting] = useState(false);
  const { mutate: deleteCoachChat } = useDeleteCoachChat();

  const runWithdrawal = useCallback(
    (coachNotes?: CoachNotesChoice) => {
      withdrawHealthConsent(coachNotes).then(
        () => {
          toast.success("Health details removed");
          // The cached account still holds the body measurements.
          void checkAuth();
        },
        (err: unknown) => {
          logger.error("Health-data consent withdrawal failed", err);
          toast.error("Couldn't withdraw. Please try again.");
        },
      );
    },
    [withdrawHealthConsent, toast, checkAuth],
  );

  // The notes question follows the withdrawal confirmation in the same sheet,
  // so it waits until that sheet has closed. Asked unless the list on the
  // "What Coach knows" screen is known to be empty. That list leaves out
  // archived and rejected notes, which Coach never reads: an account with
  // only those is not asked and keeps them.
  // Coach writes both while the user chats, so they are read again when this
  // screen comes back; until then the lists aren't known to be empty.
  const notebook = useNotebookEntries();
  const dayNotes = useDayNotes();
  useRefreshOnFocus(() => {
    void notebook.refetch();
    void dayNotes.refetch();
  });
  const hasNoCoachNotes =
    !notebook.isFetching &&
    !dayNotes.isFetching &&
    // Failed to read again: the empty list is an old one.
    !notebook.isError &&
    !dayNotes.isError &&
    notebook.data?.length === 0 &&
    dayNotes.data?.notes.length === 0;
  // The Coach reads and writes notes with Pro only. Without it the way to
  // them stays while there may be any to see or delete.
  const isPro = usePremiumFeature("coachPro");
  // `isError` alone is false while a list that never loaded is read again.
  const isUnread = (list: typeof notebook | typeof dayNotes) =>
    list.isError || (!list.data && list.errorUpdateCount > 0);
  const showsCoachKnows =
    isPro ||
    isUnread(notebook) ||
    isUnread(dayNotes) ||
    !!notebook.data?.length ||
    !!dayNotes.data?.notes.length;
  const [notesQuestionDue, setNotesQuestionDue] = useState(false);
  useEffect(() => {
    if (!notesQuestionDue || isOpen) return;
    confirm({
      ...COACH_NOTES_AT_WITHDRAWAL_PROMPT,
      onConfirm: () => {
        setNotesQuestionDue(false);
        runWithdrawal("delete");
      },
      // Also a swipe away: the withdrawal was already confirmed, and keeping
      // is the answer that deletes nothing.
      onCancel: () => {
        setNotesQuestionDue(false);
        runWithdrawal("keep");
      },
    });
  }, [notesQuestionDue, isOpen, confirm, runWithdrawal]);

  // The navigator renders the header as a sibling `behindContentA11yProps`
  // can't reach — hide its default back button while the sheet is presented
  // so TalkBack/VoiceOver can't swipe past the sheet to it. See
  // todos/archive/P2-2026-09-05-confirmation-sheet-lacks-android-talkback-focus-trap.md.
  useEffect(() => {
    navigation.setOptions({ headerBackVisible: !isOpen });
  }, [isOpen, navigation]);

  const handleDeleteAccount = useCallback(
    async (proof: DeleteAccountProof, secondFactor?: SecondFactorInput) => {
      // deleteAccount throws on failure (e.g. wrong password). Let the modal
      // surface the error and keep itself open — only close on success.
      // false = the Apple sheet was cancelled: nothing deleted, stay open.
      const deleted = secondFactor
        ? await deleteAccount(proof, secondFactor)
        : await deleteAccount(proof);
      if (deleted) setShowDeleteAccountModal(false);
      return deleted;
      // No explicit navigation needed: the root navigator gate switches to
      // the auth stack when `isAuthenticated` flips to false.
    },
    [deleteAccount],
  );

  const handleChangeEmail = useCallback(
    async (
      newEmail: string,
      password: string,
      secondFactor?: SecondFactorInput,
    ) => {
      // changeEmail throws on wrong password / duplicate / rate-limit — let the
      // modal surface it and stay open. Only close + confirm on success.
      const result = await changeEmail(newEmail, password, secondFactor);
      setShowChangeEmailModal(false);
      Alert.alert(
        "Email Updated",
        result.status === "verification_pending"
          ? "Almost done — check your new inbox for a verification link to confirm the change."
          : "Your email address has been updated.",
      );
    },
    [changeEmail],
  );

  const performExport = useCallback(async () => {
    if (isExporting) return;
    setIsExporting(true);
    try {
      const res = await apiRequest("GET", "/api/users/me/export");
      const json = await res.text();
      await Share.share({
        title: "OCRecipes Data Export",
        message: json,
      });
    } catch (error) {
      const message =
        error instanceof ApiError && error.code === ErrorCode.RATE_LIMITED
          ? "You have already exported recently. Please wait before trying again."
          : "Could not export your data. Please try again.";
      Alert.alert("Export Failed", message);
    } finally {
      setIsExporting(false);
    }
  }, [isExporting]);

  const handleExportData = useCallback(() => {
    // Warn the user before broadcasting their full personal-data payload through
    // the system share sheet — recipients of the share will see plaintext PII.
    Alert.alert(
      "Export My Data",
      "This will create a JSON copy of all data we hold for you (profile, scan history, meal plans, chats, etc.) and open the share sheet. Anyone you share the file with will see this data in plain text. Continue?",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Export",
          onPress: () => {
            void performExport();
          },
        },
      ],
    );
  }, [performExport]);

  const handleSelectMeasurementUnit = useCallback(
    (next: MeasurementUnit) => {
      if (next === measurementUnit) return;
      haptics.selection();
      // measurementUnit lives on the user record — persist via /api/auth/profile.
      updateUser({ measurementUnit: next }).catch(() => {
        Alert.alert(
          "Could not save",
          "Failed to update your measurement unit. Please try again.",
        );
      });
    },
    [measurementUnit, haptics, updateUser],
  );

  const handlePress = useCallback(
    (id: string) => {
      haptics.selection();
      switch (id) {
        case "editProfile":
          navigation.navigate("EditDietaryProfile");
          break;
        case "tasteProfile":
          navigation.navigate("TasteProfile");
          break;
        case "goals":
          navigation.navigate("GoalSetup");
          break;
        case "coachReminders":
          navigation.navigate("CoachReminders");
          break;
        case "coachKnows":
          navigation.navigate("NotebookScreen");
          break;
        case "deleteCoachChat":
          confirm({
            title: "Delete Coach chat?",
            message:
              "Every message in your Coach chat is deleted for good, on all your devices. This can't be undone. Your food logs, recipes, plans, side chats and the notes in What Coach knows stay.",
            confirmLabel: "Delete for good",
            destructive: true,
            onConfirm: () =>
              deleteCoachChat(undefined, {
                onSuccess: () => toast.success("Coach chat deleted"),
                onError: () =>
                  toast.error("Couldn't delete the chat. Please try again."),
              }),
          });
          break;
        case "aiSends":
          navigation.navigate("AiSends");
          break;
        case "realtimeVoiceTest":
          navigation.navigate("RealtimeVoiceTest");
          break;
        case "cardResults":
          navigation.navigate("CardResults");
          break;
        case "kitGallery":
          navigation.navigate("KitGallery");
          break;
        case "subscription":
          if (isPremium) {
            if (Platform.OS === "ios") {
              void Linking.openURL(
                "https://apps.apple.com/account/subscriptions",
              );
            } else {
              void Linking.openURL(
                "https://play.google.com/store/account/subscriptions",
              );
            }
          } else {
            setShowUpgradeModal(true);
          }
          break;
        case "signInMethods":
          navigation.navigate("SignInMethods");
          break;
        case "changeEmail":
          // Changing the email re-auths with the password; an Apple-only
          // account has none, so the modal could only ever fail.
          if (signInMethods && !signInMethods.password) {
            confirm({
              title: "Set up a password first",
              message:
                "Changing your email needs your password. Set one up in Sign-in methods.",
              confirmLabel: "Open Sign-in methods",
              onConfirm: () => navigation.navigate("SignInMethods"),
            });
            break;
          }
          setShowChangeEmailModal(true);
          break;
        case "exportData":
          handleExportData();
          break;
        case "clearSiteData":
          // Same in-app sheet as sign-out (see below for why not Alert.alert).
          confirm({
            title: "Clear site data",
            message:
              "This signs you out of any recipe websites you signed in to inside OCRecipes. Your OCRecipes account is not affected.",
            confirmLabel: "Clear",
            destructive: true,
            onConfirm: () => {
              void clearImportBrowserData().then((cleared) => {
                if (cleared) toast.success("Site data cleared");
                else toast.error("Couldn't clear site data");
              });
            },
          });
          break;
        case "aiSharing":
          // Off → the full question, which names the companies. On → confirm,
          // then stop sending.
          if (!aiSharingStatus?.allowed) {
            openAiSharing();
            break;
          }
          confirm({
            ...AI_SHARING_OFF_PROMPT,
            onConfirm: () => {
              answerAiSharing(false).then(
                () => toast.success("AI features are off"),
                (err: unknown) => {
                  logger.error("Turning AI sharing off failed", err);
                  toast.error("Couldn't turn it off. Please try again.");
                },
              );
            },
          });
          break;
        case "withdrawHealthConsent":
          confirm({
            ...WITHDRAW_HEALTH_CONSENT_PROMPT,
            onConfirm: () => {
              if (hasNoCoachNotes) runWithdrawal();
              else setNotesQuestionDue(true);
            },
          });
          break;
        case "signout":
          // In-app ConfirmationModal sheet, NEVER a native Alert.alert: on the
          // CI iOS simulator the UIAlertController renders on screen but is
          // intermittently ABSENT from the accessibility hierarchy for 30s+
          // (issue #908, run 33935553286 attempt-1 dump — screenshot shows the
          // alert, the hierarchy has no alert nodes), so neither Maestro nor
          // assistive tech can reliably drive it. The sheet lives in the app's
          // own view tree and is always exposed — and matches this screen's
          // sibling confirms (DeleteAccountModal/ChangeEmailModal). The
          // distinct "Yes, Sign Out" label gives E2E a unique full-string
          // selector (the Settings row and sheet title both read "Sign Out").
          confirm({
            title: "Sign Out",
            message: "Are you sure you want to sign out?",
            confirmLabel: "Yes, Sign Out",
            destructive: true,
            onConfirm: () => {
              void logout();
            },
          });
          break;
        case "deleteAccount":
          if (signInMethodsError) refetchSignInMethods();
          setShowDeleteAccountModal(true);
          break;
      }
    },
    [
      haptics,
      navigation,
      isPremium,
      logout,
      handleExportData,
      confirm,
      signInMethods,
      signInMethodsError,
      refetchSignInMethods,
      toast,
      runWithdrawal,
      hasNoCoachNotes,
      aiSharingStatus,
      answerAiSharing,
      deleteCoachChat,
    ],
  );

  const visibleItems = SETTINGS_ITEMS.filter(
    (item) =>
      (!item.iosOnly || Platform.OS === "ios") &&
      (!item.devOnly || __DEV__) &&
      (item.id !== "coachKnows" || showsCoachKnows) &&
      (!item.internalOnly || isInternalBuild() || kitUnlocked) &&
      // Nothing to withdraw until the consent is on record.
      (item.id !== "withdrawHealthConsent" || healthConsented),
  );

  const openLegalUrl = useCallback(
    async (url: string, fallbackLabel: string) => {
      try {
        haptics.selection();
      } catch {
        // Haptics may fail in simulators or restricted environments — never
        // block opening a legal URL on a secondary effect.
      }
      // Call openURL directly. `canOpenURL` is unreliable for HTTP(S) on
      // iOS (false negatives without LSApplicationQueriesSchemes entries)
      // and would block users from reaching required legal documents.
      try {
        await Linking.openURL(url);
      } catch (error) {
        logger.warn("Failed to open legal URL", { url, error });
        Alert.alert(
          "Unable to open link",
          `Please visit ${fallbackLabel} in your browser: ${url}`,
        );
      }
    },
    [haptics],
  );

  // Read from the installed binary (`expo-application`) and the update runtime
  // (`expo-updates`), NOT `Constants.expoConfig` — that describes the running
  // manifest, so after an OTA it reports the update's version instead of the
  // binary's, which is the exact confusion this block exists to resolve.
  const buildInfo = formatBuildInfo({
    appVersion: Application.nativeApplicationVersion,
    buildNumber: Application.nativeBuildVersion,
    runtimeVersion: Updates.runtimeVersion,
    channel: Updates.channel,
    updateId: Updates.updateId,
    createdAtIso: toCreatedAtIso(Updates.createdAt),
    isEmbeddedLaunch: Updates.isEmbeddedLaunch,
    isEnabled: Updates.isEnabled,
    isDevelopment: __DEV__,
    isEmergencyLaunch: Updates.isEmergencyLaunch,
    emergencyLaunchReason: Updates.emergencyLaunchReason,
  });

  // Hidden unlock: seven taps in a row on this block flip the Kit gallery
  // row for this device. The other taps still copy the build details; the
  // one that flips it does not, so its toast is the one that shows.
  const countKitUnlockTap = useCallback((): boolean => {
    const result = countUnlockTap(unlockTaps.current, Date.now());
    unlockTaps.current = result.state;
    if (!result.fired) return false;
    const next = !kitUnlocked;
    void setKitGalleryUnlocked(next).then((saved) => {
      if (!saved) {
        toast.error("Couldn't save that. Try again.");
        return;
      }
      setKitUnlocked(next);
      toast.success(next ? "Kit gallery unlocked" : "Kit gallery hidden");
    });
    return true;
  }, [kitUnlocked, toast]);

  const handleCopyBuildInfo = useCallback(async () => {
    if (countKitUnlockTap()) return;
    try {
      // Resolves false when the write did not happen. Announcing "copied"
      // regardless would hand the user an empty paste — the same class of
      // confident falsehood this whole block exists to stop telling.
      const copied = await Clipboard.setStringAsync(buildInfo.clipboardText);
      if (!copied) {
        toast.error("Couldn't copy build details");
        return;
      }
      toast.success("Build details copied");
    } catch (error) {
      logger.warn("Failed to copy build details", { error });
      toast.error("Couldn't copy build details");
    }
  }, [buildInfo.clipboardText, countKitUnlockTap, toast]);

  return (
    <ScreenScrollView
      style={[styles.container, { backgroundColor: theme.backgroundRoot }]}
      contentContainerStyle={{
        // Tab-bar height, not the bare safe-area inset: the tab bar floats over
        // this stack, and the inset alone clips the last rows behind it.
        paddingBottom: tabBarHeight + Spacing.xl,
      }}
    >
      <Card elevation={1} style={styles.card} {...behindContentA11yProps}>
        {visibleItems.map((item, index) => {
          // A toggle-like row names its current state, visibly and to screen
          // readers (the subtitle alone never said whether it was on).
          const stateText =
            item.id === "aiSharing" && aiSharingStatus
              ? aiSharingStatus.allowed
                ? "On"
                : "Off"
              : null;
          return (
            <React.Fragment key={item.id}>
              {index > 0 && (
                <View
                  style={[styles.divider, { backgroundColor: theme.border }]}
                />
              )}
              <Pressable
                onPress={() => handlePress(item.id)}
                accessibilityLabel={
                  stateText
                    ? `${item.label}, ${stateText.toLowerCase()}`
                    : item.label
                }
                accessibilityRole="button"
                accessibilityHint={item.subtitle ?? "Tap to open"}
                style={({ pressed }) => [
                  styles.settingsItem,
                  pressed && { opacity: 0.7 },
                ]}
              >
                <View style={styles.settingsItemLeft}>
                  <Feather
                    name={item.icon}
                    size={20}
                    color={item.danger ? theme.error : theme.textSecondary}
                    accessible={false}
                  />
                  <View style={styles.settingsText}>
                    <ThemedText
                      style={[
                        styles.settingsLabel,
                        item.danger && { color: theme.error },
                      ]}
                    >
                      {item.label}
                    </ThemedText>
                    {item.subtitle && (
                      <ThemedText
                        style={[
                          styles.settingsSubtitle,
                          { color: theme.textSecondary },
                        ]}
                      >
                        {item.subtitle}
                      </ThemedText>
                    )}
                  </View>
                </View>
                <View style={styles.settingsItemRight}>
                  {stateText && (
                    <ThemedText
                      style={[
                        styles.settingsSubtitle,
                        { color: theme.textSecondary },
                      ]}
                    >
                      {stateText}
                    </ThemedText>
                  )}
                  {!item.danger && (
                    <Feather
                      name="chevron-right"
                      size={18}
                      color={theme.textSecondary}
                      accessible={false}
                    />
                  )}
                </View>
              </Pressable>
            </React.Fragment>
          );
        })}
      </Card>

      <Card elevation={1} style={styles.card} {...behindContentA11yProps}>
        <View style={styles.unitSectionHeader}>
          <Feather
            name="sliders"
            size={20}
            color={theme.textSecondary}
            accessible={false}
          />
          <ThemedText style={styles.settingsLabel}>Units</ThemedText>
        </View>
        <View
          style={styles.unitOptionRow}
          accessibilityRole="radiogroup"
          accessibilityLabel="Measurement unit for body weight"
        >
          {MEASUREMENT_UNIT_OPTIONS.map((option) => {
            const selected = measurementUnit === option.value;
            return (
              <Pressable
                key={option.value}
                onPress={() => handleSelectMeasurementUnit(option.value)}
                accessibilityRole="radio"
                accessibilityLabel={option.label}
                accessibilityState={{ selected }}
                style={[
                  styles.unitOption,
                  {
                    backgroundColor: selected
                      ? withOpacity(theme.link, 0.12)
                      : theme.backgroundSecondary,
                    borderColor: selected ? theme.link : "transparent",
                  },
                ]}
              >
                <ThemedText
                  style={[styles.unitOptionLabel, { color: theme.text }]}
                >
                  {option.label}
                </ThemedText>
              </Pressable>
            );
          })}
        </View>
      </Card>

      <Card elevation={1} style={styles.card} {...behindContentA11yProps}>
        <Pressable
          onPress={() => openLegalUrl(PRIVACY_POLICY_URL, "our Privacy Policy")}
          accessibilityLabel="Privacy Policy"
          accessibilityRole="link"
          accessibilityHint="Opens our Privacy Policy in your browser"
          style={({ pressed }) => [
            styles.settingsItem,
            pressed && { opacity: 0.7 },
          ]}
        >
          <View style={styles.settingsItemLeft}>
            <Feather
              name="shield"
              size={20}
              color={theme.textSecondary}
              accessible={false}
            />
            <ThemedText style={styles.settingsLabel}>Privacy Policy</ThemedText>
          </View>
          <Feather
            name="external-link"
            size={18}
            color={theme.textSecondary}
            accessible={false}
          />
        </Pressable>
        <View style={[styles.divider, { backgroundColor: theme.border }]} />
        <Pressable
          onPress={() =>
            openLegalUrl(
              HEALTH_PRIVACY_POLICY_URL,
              "our Consumer Health Data Privacy Policy",
            )
          }
          accessibilityLabel="Consumer Health Data Privacy Policy"
          accessibilityRole="link"
          accessibilityHint="Opens our Consumer Health Data Privacy Policy in your browser"
          style={({ pressed }) => [
            styles.settingsItem,
            pressed && { opacity: 0.7 },
          ]}
        >
          <View style={styles.settingsItemLeft}>
            <Feather
              name="heart"
              size={20}
              color={theme.textSecondary}
              accessible={false}
            />
            <ThemedText style={styles.settingsLabel}>
              Consumer Health Data Privacy Policy
            </ThemedText>
          </View>
          <Feather
            name="external-link"
            size={18}
            color={theme.textSecondary}
            accessible={false}
          />
        </Pressable>
        <View style={[styles.divider, { backgroundColor: theme.border }]} />
        <Pressable
          onPress={() => openLegalUrl(TERMS_URL, "our Terms of Service")}
          accessibilityLabel="Terms of Service"
          accessibilityRole="link"
          accessibilityHint="Opens our Terms of Service in your browser"
          style={({ pressed }) => [
            styles.settingsItem,
            pressed && { opacity: 0.7 },
          ]}
        >
          <View style={styles.settingsItemLeft}>
            <Feather
              name="file-text"
              size={20}
              color={theme.textSecondary}
              accessible={false}
            />
            <ThemedText style={styles.settingsLabel}>
              Terms of Service
            </ThemedText>
          </View>
          <Feather
            name="external-link"
            size={18}
            color={theme.textSecondary}
            accessible={false}
          />
        </Pressable>
        <View style={[styles.divider, { backgroundColor: theme.border }]} />
        <Pressable
          onPress={() =>
            openLegalUrl(DATA_SOURCES_URL, "our data sources page")
          }
          accessibilityLabel="Data Sources"
          accessibilityRole="link"
          accessibilityHint="Opens our data sources in your browser"
          style={({ pressed }) => [
            styles.settingsItem,
            pressed && { opacity: 0.7 },
          ]}
        >
          <View style={styles.settingsItemLeft}>
            <Feather
              name="database"
              size={20}
              color={theme.textSecondary}
              accessible={false}
            />
            <ThemedText style={styles.settingsLabel}>Data Sources</ThemedText>
          </View>
          <Feather
            name="external-link"
            size={18}
            color={theme.textSecondary}
            accessible={false}
          />
        </Pressable>
      </Card>

      {user && (
        <ThemedText
          style={[styles.footer, { color: theme.textSecondary }]}
          {...behindContentA11yProps}
        >
          Signed in as {user.displayName || user.username}
        </ThemedText>
      )}

      {/*
        One a11y node, not three: the composed label reads as prose so a bug
        reporter can hear the whole build identity in one focus. Role is
        "button" rather than "text" because the row genuinely acts on tap —
        claiming "text" would hide the copy affordance from VoiceOver.
      */}
      <Pressable
        onPress={handleCopyBuildInfo}
        accessibilityRole="button"
        accessibilityLabel={buildInfo.accessibilityLabel}
        accessibilityHint="Copies build details to the clipboard for a bug report"
        style={({ pressed }) => [
          styles.versionBlock,
          pressed && { opacity: 0.7 },
        ]}
        {...behindContentA11yProps}
      >
        {buildInfo.lines.map((line) => (
          <ThemedText
            key={line}
            accessible={false}
            style={[styles.versionLabel, { color: theme.textSecondary }]}
          >
            {line}
          </ThemedText>
        ))}
      </Pressable>

      <UpgradeModal
        visible={showUpgradeModal}
        onClose={() => setShowUpgradeModal(false)}
      />

      <DeleteAccountModal
        visible={showDeleteAccountModal}
        onClose={() => setShowDeleteAccountModal(false)}
        onConfirm={handleDeleteAccount}
        showSubscriptionWarning={isPremium}
        signInMethods={signInMethods}
        loadError={signInMethodsError}
        askCode={mfaEnabled}
      />

      <ChangeEmailModal
        visible={showChangeEmailModal}
        onClose={() => setShowChangeEmailModal(false)}
        onConfirm={handleChangeEmail}
        currentEmail={user?.email}
        askCode={mfaEnabled}
      />

      <ConfirmationModal />
    </ScreenScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  card: {
    marginHorizontal: Spacing.lg,
    marginTop: Spacing.lg,
  },
  settingsItem: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: Spacing.md,
    paddingHorizontal: Spacing.lg,
    minHeight: 48,
  },
  settingsItemLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.md,
    flex: 1,
  },
  settingsItemRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
  },
  settingsText: {
    flex: 1,
  },
  settingsLabel: {
    fontSize: 15,
    // Else a long one runs into the icon at the end of its row.
    flexShrink: 1,
  },
  settingsSubtitle: {
    fontSize: 13,
    marginTop: Spacing.xs,
  },
  unitSectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.md,
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.md,
    paddingBottom: Spacing.sm,
  },
  unitOptionRow: {
    flexDirection: "row",
    gap: Spacing.sm,
    paddingHorizontal: Spacing.lg,
    paddingBottom: Spacing.md,
  },
  unitOption: {
    flex: 1,
    minHeight: 44,
    justifyContent: "center",
    alignItems: "center",
    borderRadius: BorderRadius.md,
    borderWidth: 2,
    paddingHorizontal: Spacing.md,
  },
  unitOptionLabel: {
    fontSize: 14,
    fontFamily: FontFamily.semiBold,
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    marginHorizontal: Spacing.lg,
  },
  footer: {
    textAlign: "center",
    fontSize: 12,
    marginTop: Spacing.xl,
  },
  // minHeight keeps the three 11pt lines above the 44pt touch-target floor.
  versionBlock: {
    alignItems: "center",
    justifyContent: "center",
    minHeight: 44,
    marginTop: Spacing.sm,
    paddingVertical: Spacing.sm,
    paddingHorizontal: Spacing.lg,
  },
  versionLabel: {
    textAlign: "center",
    fontSize: 11,
    lineHeight: 16,
  },
});
