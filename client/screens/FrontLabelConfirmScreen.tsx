import React, { useState, useCallback, useEffect, useRef } from "react";
import {
  StyleSheet,
  View,
  ScrollView,
  Image,
  AccessibilityInfo,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  useNavigation,
  useRoute,
  type RouteProp,
} from "@react-navigation/native";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Feather } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { deleteAsync } from "expo-file-system/legacy";
import Animated, { FadeInUp } from "react-native-reanimated";

import { ThemedText } from "@/components/ThemedText";
import { ThemedView } from "@/components/ThemedView";
import { Card } from "@/components/Card";
import { Button } from "@/components/Button";
import { InlineError } from "@/components/InlineError";
import { useTheme } from "@/hooks/useTheme";
import { useHaptics } from "@/hooks/useHaptics";

import {
  Spacing,
  BorderRadius,
  withOpacity,
  FontFamily,
} from "@/constants/theme";
import { ApiError } from "@/lib/api-error";
import { uploadFrontLabelPhoto, confirmFrontLabel } from "@/lib/photo-upload";
import {
  getConfidenceTier,
  getConfidenceHapticType,
  getConfidenceColor,
} from "@/lib/confidence";
import { shouldReplaceWithAIFrontLabel } from "@/screens/front-label-confirm-utils";
import type { RootStackParamList } from "@/navigation/RootStackNavigator";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import type { FrontLabelExtractionResult } from "@shared/types/front-label";

type NavigationProp = NativeStackNavigationProp<
  RootStackParamList,
  "FrontLabelConfirm"
>;
type ScreenRoute = RouteProp<RootStackParamList, "FrontLabelConfirm">;

// Cross-screen signal that a product's front label was saved. LabelAnalysis
// keeps its verification result — and with it the "Scan Front Label" CTA —
// mounted underneath this screen, and nothing else is shared between the two,
// so the save is published to the query cache for LabelAnalysis to read when
// it regains focus. A `__`-prefixed sentinel, not an API path: no query ever
// fetches it, and App.tsx's persisted-key allowlist keeps it in memory. See
// docs/solutions/design-patterns/query-cache-as-ephemeral-client-store-2026-09-29.md.
const FRONT_LABEL_SAVED_KEY = ["__frontLabelSaved"] as const;

/** Query-cache key recording that `barcode`'s front label was saved. */
export const frontLabelSavedKey = (barcode: string) =>
  [...FRONT_LABEL_SAVED_KEY, barcode] as const;

/**
 * Code-specific user-safe copy for known front-label `ApiError` codes.
 *
 * Keys mirror the codes the front-label routes actually return via `sendError`
 * (`server/routes/verification.ts`): the upload route emits `VALIDATION_ERROR`
 * (no/invalid photo, bad barcode, back label not yet verified) and
 * `AI_NOT_CONFIGURED`; the confirm route emits `NOT_FOUND` (expired session).
 */
const FRONT_LABEL_ERROR_COPY: Partial<Record<string, string>> = {
  VALIDATION_ERROR:
    "Verify the nutrition label first, then retake the front of the package.",
  AI_NOT_CONFIGURED:
    "AI analysis is temporarily unavailable. Please try again later.",
  NOT_FOUND: "This scan expired. Please retake the photo.",
};

/**
 * Map a front-label upload/confirm error to user-safe static copy.
 *
 * Never surfaces the raw server `error.message` (which is `apiRequest`'s
 * `"<status>: <body>"`). Discriminates on `ApiError.code` against a static
 * copy map; unknown codes (and plain `Error`s) fall through to the generic
 * fallback. `photo-upload.ts` now throws a code-carrying `ApiError`, so the
 * map fires for the codes the front-label routes return.
 */
function frontLabelErrorMessage(
  err: unknown,
  fallback = "Could not analyze front label. Please try again.",
): string {
  if (err instanceof ApiError && err.code) {
    return FRONT_LABEL_ERROR_COPY[err.code] ?? fallback;
  }
  return fallback;
}

export default function FrontLabelConfirmScreen() {
  const navigation = useNavigation<NavigationProp>();
  const route = useRoute<ScreenRoute>();
  const { theme } = useTheme();
  const haptics = useHaptics();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const { imageUri, barcode, data: initialData } = route.params;

  // Delete the captured temp photo once this flow ends. Unmount only — never
  // useFocusEffect: both real exits (the confirm-success pop(2) below and
  // Retake's goBack()) are true unmounts, and nothing keeps this screen
  // mounted-but-blurred, unlike LabelAnalysisScreen's front-label-CTA case.
  // uploadFrontLabelPhoto's own cleanup only removes ITS internally
  // compressed copy, never the original imageUri this screen was handed —
  // see docs/solutions/design-patterns/compress-upload-cleanup-for-image-uploads-2026-05-13.md.
  useEffect(() => {
    return () => {
      deleteAsync(imageUri, { idempotent: true }).catch(() => {});
    };
  }, [imageUri]);

  const [sessionId, setSessionId] = useState<string | null>(
    route.params.sessionId,
  );
  const [data, setData] = useState<FrontLabelExtractionResult>(initialData);
  const [dataSource, setDataSource] = useState<"local" | "ai">(
    route.params.sessionId ? "ai" : "local",
  );
  const [showUpdatedToast, setShowUpdatedToast] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const localDataRef = useRef<FrontLabelExtractionResult>(initialData);
  const dataSourceRef = useRef<"local" | "ai">(
    route.params.sessionId ? "ai" : "local",
  );

  // When launched with sessionId=null, run the AI upload in the background
  useEffect(() => {
    if (route.params.sessionId !== null) return;

    let cancelled = false;
    let toastTimer: ReturnType<typeof setTimeout> | null = null;

    uploadFrontLabelPhoto(imageUri, barcode)
      .then((result) => {
        if (cancelled) return;
        const shouldReplace = shouldReplaceWithAIFrontLabel(
          localDataRef.current,
          result.data,
        );

        if (shouldReplace) {
          setData(result.data);
          if (dataSourceRef.current === "local") {
            setShowUpdatedToast(true);
            toastTimer = setTimeout(() => setShowUpdatedToast(false), 3000);
          }
        }
        setSessionId(result.sessionId);
        dataSourceRef.current = "ai";
        setDataSource("ai");
      })
      .catch((err: Error) => {
        if (cancelled) return;
        const message = frontLabelErrorMessage(err);
        // InlineError announces it (iOS effect + Android assertive live region).
        setUploadError(message);
      });

    return () => {
      cancelled = true;
      if (toastTimer) clearTimeout(toastTimer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only run on mount
  }, []);

  // Computed once: rendered by the banner and spoken by the upgrade announcer.
  const confidenceTier =
    dataSource === "ai" ? getConfidenceTier(data.confidence) : null;
  const confidenceBannerMessage =
    confidenceTier === "low"
      ? "Low confidence — review carefully before saving"
      : confidenceTier === "medium"
        ? "Some details may be inaccurate — review before saving"
        : null;

  // One merged announce on the local -> AI upgrade. The toast and the banner
  // have no edge of their own: showUpdatedToast turns true only in the same
  // callback as setDataSource("ai"), so they land in the same commit as the
  // edge and a separate announce would collide on iOS
  // (docs/solutions/logic-errors/two-announceforaccessibility-same-commit-collide-ios-2026-07-21.md).
  // `data` has no writer after the upload callback: a later writer would NOT
  // be re-announced. The announce is ungated because neither surface has a
  // live region (or role) — do not add one, TalkBack would speak it twice.
  // The toast's 3-second hide cannot re-announce: the guard is the
  // dataSource edge. This needs its own prev-value ref (silent on mount), not
  // dataSourceRef, which is already "ai" by the time this effect runs.
  const prevDataSourceRef = useRef(dataSource);
  useEffect(() => {
    const upgraded =
      dataSource === "ai" && prevDataSourceRef.current === "local";
    prevDataSourceRef.current = dataSource;
    if (!upgraded) return;
    const parts: string[] = [];
    if (showUpdatedToast) parts.push("Updated with AI analysis");
    if (confidenceBannerMessage) parts.push(confidenceBannerMessage); // caution last
    if (parts.length > 0) {
      AccessibilityInfo.announceForAccessibility(parts.join(". "));
    }
  }, [dataSource, showUpdatedToast, confidenceBannerMessage]);

  const [confirmError, setConfirmError] = useState<string | null>(null);

  const { mutate: confirmSave, isPending: isConfirming } = useMutation({
    mutationFn: () => confirmFrontLabel(sessionId!, barcode),
    onSuccess: () => {
      // Publish the save BEFORE pop(2): LabelAnalysis's focus effect reads it
      // the moment pop(2) returns focus there. No query observes this key, so
      // pin its gcTime before the first write — the default 5 minutes would
      // drop it early (docs/rules/hooks.md, ephemeral query-cache state).
      queryClient.setQueryDefaults(FRONT_LABEL_SAVED_KEY, { gcTime: Infinity });
      queryClient.setQueryData<boolean>(frontLabelSavedKey(barcode), true);
      haptics.notification(
        getConfidenceHapticType(getConfidenceTier(data.confidence)),
      );
      AccessibilityInfo.announceForAccessibility(
        "Product details saved successfully",
      );
      navigation.pop(2);
    },
    onError: (err: Error) => {
      haptics.notification(Haptics.NotificationFeedbackType.Error);
      const message = frontLabelErrorMessage(
        err,
        "Failed to save product details",
      );
      // InlineError announces it (iOS effect + Android assertive live region).
      setConfirmError(message);
    },
    // The onError above already sets a visible confirmError on failure.
    meta: { silentError: true },
  });

  const handleConfirm = useCallback(() => {
    haptics.impact(Haptics.ImpactFeedbackStyle.Medium);
    setConfirmError(null);
    confirmSave();
  }, [confirmSave, haptics]);

  const handleRetake = useCallback(() => {
    haptics.impact(Haptics.ImpactFeedbackStyle.Light);
    // goBack (not replace/navigate) — the Scan(front-label) instance that
    // pushed this screen is already directly beneath it on the stack, and it
    // re-arms its camera on refocus (ScanScreen's isFocused effect). Popping
    // back to it keeps the stack shape the eventual success pop(2) expects;
    // replace() or navigate() would each insert an extra level, making pop(2)
    // land short (on a live camera, or on this now-stale screen).
    navigation.goBack();
  }, [navigation, haptics]);

  const hasAnyData =
    data.brand || data.productName || data.netWeight || data.claims.length > 0;

  const isConfirmDisabled = !sessionId || isConfirming || !!uploadError;

  return (
    <ThemedView
      style={[styles.container, { paddingBottom: insets.bottom + Spacing.md }]}
      accessibilityViewIsModal
    >
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* Photo thumbnail */}
        <View style={styles.imageContainer}>
          <Image
            source={{ uri: imageUri }}
            style={[
              styles.thumbnail,
              { borderColor: withOpacity(theme.border, 0.3) },
            ]}
            accessibilityLabel="Front of package photo"
          />
          {/* Source badge */}
          {dataSource === "local" && !uploadError && (
            <View
              style={[
                styles.sourceBadge,
                { backgroundColor: withOpacity(theme.warning, 0.15) },
              ]}
            >
              <ThemedText
                style={[
                  styles.sourceBadgeText,
                  { color: theme.badgeWarningText },
                ]}
              >
                Scanned locally
              </ThemedText>
            </View>
          )}
        </View>

        {/* AI-updated toast */}
        {showUpdatedToast && (
          <Animated.View
            entering={FadeInUp}
            style={[styles.toast, { backgroundColor: theme.accentSolid }]}
          >
            <ThemedText style={styles.toastText}>
              Updated with AI analysis
            </ThemedText>
          </Animated.View>
        )}

        {/* Upload error */}
        <InlineError message={uploadError} />

        {/* Confidence warning */}
        {confidenceTier &&
          confidenceBannerMessage &&
          (() => {
            const color = getConfidenceColor(theme, confidenceTier);
            return (
              <View
                style={[
                  styles.warningBanner,
                  { backgroundColor: withOpacity(color, 0.12) },
                ]}
              >
                <Feather
                  name="alert-triangle"
                  size={16}
                  color={color}
                  accessible={false}
                />
                <ThemedText style={[styles.warningText, { color }]}>
                  {confidenceBannerMessage}
                </ThemedText>
              </View>
            );
          })()}

        {/* Waiting for AI hint */}
        {dataSource === "local" && !uploadError && (
          <View
            style={[
              styles.warningBanner,
              { backgroundColor: withOpacity(theme.textSecondary, 0.08) },
            ]}
          >
            <Feather name="clock" size={16} color={theme.textSecondary} />
            <ThemedText
              style={[styles.warningText, { color: theme.textSecondary }]}
            >
              Verifying with AI — Confirm will enable shortly
            </ThemedText>
          </View>
        )}

        {/* Extracted data card */}
        <Card style={styles.dataCard}>
          <ThemedText accessibilityRole="header" style={styles.sectionTitle}>
            Product Details
          </ThemedText>

          <DataRow label="Brand" value={data.brand} theme={theme} />
          <DataRow label="Product" value={data.productName} theme={theme} />
          <DataRow label="Net Weight" value={data.netWeight} theme={theme} />

          {/* Claims chips */}
          <View style={styles.claimsSection}>
            <ThemedText style={styles.claimsLabel}>Claims</ThemedText>
            {data.claims.length > 0 ? (
              <View style={styles.chipContainer}>
                {data.claims.map((claim, index) => (
                  <View
                    key={index}
                    style={[
                      styles.chip,
                      { backgroundColor: withOpacity(theme.success, 0.12) },
                    ]}
                  >
                    <ThemedText
                      style={[styles.chipText, { color: theme.success }]}
                    >
                      {claim}
                    </ThemedText>
                  </View>
                ))}
              </View>
            ) : (
              <ThemedText
                style={[styles.notDetected, { color: theme.textSecondary }]}
              >
                No claims detected
              </ThemedText>
            )}
          </View>
        </Card>

        {!hasAnyData && (
          <ThemedText
            style={[styles.emptyHint, { color: theme.textSecondary }]}
          >
            No product details were detected. Try retaking the photo with better
            lighting.
          </ThemedText>
        )}

        <InlineError message={confirmError} />
      </ScrollView>

      {/* Action buttons */}
      <View style={styles.buttonRow}>
        <Button
          onPress={handleRetake}
          variant="secondary"
          style={styles.retakeButton}
          accessibilityLabel="Retake front of package photo"
        >
          Retake
        </Button>
        <Button
          onPress={handleConfirm}
          loading={isConfirming}
          disabled={isConfirmDisabled}
          style={styles.confirmButton}
          accessibilityLabel={
            sessionId
              ? "Confirm and save product details"
              : "Waiting for AI analysis before confirming"
          }
        >
          Looks Good
        </Button>
      </View>
    </ThemedView>
  );
}

function DataRow({
  label,
  value,
  theme,
}: {
  label: string;
  value: string | null;
  theme: { textSecondary: string };
}) {
  return (
    <View style={styles.dataRow}>
      <ThemedText style={styles.dataLabel}>{label}</ThemedText>
      {value ? (
        <ThemedText style={styles.dataValue}>{value}</ThemedText>
      ) : (
        <ThemedText
          style={[styles.notDetected, { color: theme.textSecondary }]}
        >
          Not detected
        </ThemedText>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  scrollContent: {
    padding: Spacing.lg,
    gap: Spacing.md,
  },
  imageContainer: {
    alignItems: "center",
    gap: Spacing.xs,
  },
  thumbnail: {
    width: 200,
    height: 200,
    borderRadius: BorderRadius.lg,
    borderWidth: 1,
  },
  sourceBadge: {
    paddingHorizontal: Spacing.sm,
    paddingVertical: 4,
    borderRadius: BorderRadius.full,
  },
  sourceBadgeText: {
    fontSize: 12,
    fontFamily: FontFamily.semiBold,
  },
  toast: {
    alignSelf: "center",
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.xs,
    borderRadius: BorderRadius.full,
  },
  toastText: {
    color: "#FFFFFF", // hardcoded
    fontSize: 13,
    fontFamily: FontFamily.semiBold,
  },
  warningBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
    padding: Spacing.sm,
    borderRadius: BorderRadius.md,
  },
  warningText: {
    fontSize: 13,
    flex: 1,
  },
  dataCard: {
    gap: Spacing.sm,
  },
  sectionTitle: {
    fontSize: 17,
    fontFamily: FontFamily.semiBold,
    marginBottom: Spacing.xs,
  },
  dataRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingVertical: Spacing.xs,
  },
  dataLabel: {
    fontSize: 15,
    fontFamily: FontFamily.medium,
  },
  dataValue: {
    fontSize: 15,
    flex: 1,
    textAlign: "right",
    marginLeft: Spacing.md,
  },
  notDetected: {
    fontSize: 14,
    fontStyle: "italic",
  },
  claimsSection: {
    marginTop: Spacing.xs,
  },
  claimsLabel: {
    fontSize: 15,
    fontFamily: FontFamily.medium,
    marginBottom: Spacing.xs,
  },
  chipContainer: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: Spacing.xs,
  },
  chip: {
    paddingHorizontal: Spacing.sm,
    paddingVertical: 4,
    borderRadius: BorderRadius.full,
  },
  chipText: {
    fontSize: 13,
    fontFamily: FontFamily.medium,
  },
  emptyHint: {
    fontSize: 14,
    textAlign: "center",
    lineHeight: 20,
  },
  buttonRow: {
    flexDirection: "row",
    gap: Spacing.sm,
    paddingHorizontal: Spacing.lg,
  },
  retakeButton: {
    flex: 1,
  },
  confirmButton: {
    flex: 2,
  },
});
