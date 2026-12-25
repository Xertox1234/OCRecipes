import React, { useState, useCallback, useRef, useEffect } from "react";
import {
  StyleSheet,
  View,
  Pressable,
  Linking,
  Image,
  ScrollView,
  ActivityIndicator,
  AccessibilityInfo,
  Alert,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Feather } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import * as ImagePicker from "expo-image-picker";
import { deleteAsync } from "expo-file-system/legacy";
import { useNavigation, useIsFocused } from "@react-navigation/native";

import { ThemedText } from "@/components/ThemedText";
import { UpgradeModal } from "@/components/UpgradeModal";
import { EmptyState } from "@/components/EmptyState";
import { useCameraTheme } from "@/hooks/useCameraTheme";
import { useTheme } from "@/hooks/useTheme";
import { useHaptics } from "@/hooks/useHaptics";
import { usePremiumContext } from "@/context/PremiumContext";
import { useReceiptScanCount } from "@/hooks/useReceiptScan";
import {
  Spacing,
  BorderRadius,
  CameraColors,
  FontFamily,
} from "@/constants/theme";
import { logger } from "@/lib/logger";
import {
  CameraView,
  useCameraPermissions,
  recognizeTextFromPhoto,
  type CameraRef,
} from "@/camera";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import type { RootStackParamList } from "@/navigation/RootStackNavigator";
import { useMarkFeatureUsed } from "@/hooks/useFeatureTip";

const MAX_PHOTOS = 3;

export default function ReceiptCaptureScreen() {
  // Opening this screen counts as using the feature, so its tips stop.
  useMarkFeatureUsed("receiptScan");
  const insets = useSafeAreaInsets();
  const { theme } = useTheme();
  const cameraTheme = useCameraTheme();
  const haptics = useHaptics();
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const isFocused = useIsFocused();
  const {
    isPremium,
    isPremiumResolved,
    isPremiumStatusError,
    refreshSubscription,
  } = usePremiumContext();
  const { data: scanCount } = useReceiptScanCount(isPremium);

  const {
    permission,
    isLoading: permissionLoading,
    requestPermission,
  } = useCameraPermissions();

  const cameraRef = useRef<CameraRef>(null);
  const [photos, setPhotos] = useState<string[]>([]);
  const [ocrTexts, setOcrTexts] = useState<(string | undefined)[]>([]);
  const [isCapturing, setIsCapturing] = useState(false);

  // Mirrors `photos` for the unmount cleanup below — a `[]`-deps effect
  // cleanup closes over the value from the initial render, so a live ref is
  // the only way for it to see the latest captured list. Mirrored in an
  // effect (React Compiler rejects a render-body write); its readers — the
  // unmount cleanup and handleRemovePhoto (a tap) — both run after commit.
  const photosRef = useRef(photos);
  useEffect(() => {
    photosRef.current = photos;
  }, [photos]);
  // Set right before navigation.replace("ReceiptReview", ...) hands the
  // photos off — `replace` unmounts this screen, and without this flag the
  // unmount cleanup below would delete the files ReceiptReview just received.
  const handedOffRef = useRef(false);
  // A capture's file exists before it joins `photos` (on-device OCR runs
  // first), so the unmount cleanup must see it here too.
  const pendingCaptureRef = useRef<string | null>(null);
  // Set by the unmount cleanup. A takePicture still writing when the screen
  // unmounts resolves after that cleanup ran, so its file must be deleted by
  // handleCapture itself.
  const unmountedRef = useRef(false);

  // Premium gate: the wall is only for a user known to be free. While the
  // status is unknown (loading, or the fetch failed) the screen shows neither
  // the wall nor the camera — see the early return below.
  const shouldShowUpgrade = isPremiumResolved && !isPremium;

  // Announce a failed status check when it appears (not on mount — the
  // error screen's own label is read when focus lands on it).
  const statusErrorShownRef = useRef(isPremiumStatusError);
  useEffect(() => {
    if (isPremiumStatusError && !statusErrorShownRef.current) {
      AccessibilityInfo.announceForAccessibility("Couldn't check your plan.");
    }
    statusErrorShownRef.current = isPremiumStatusError;
  }, [isPremiumStatusError]);

  // Delete every still-captured photo when this screen is abandoned (closed
  // without tapping Done) — the only path that doesn't already delete its
  // own files (handleRemovePhoto deletes immediately; handleDone hands the
  // set off to ReceiptReview via handedOffRef above).
  useEffect(() => {
    // Reset on (re)mount: StrictMode's dev double-invoke runs this cleanup once
    // before the real mount.
    unmountedRef.current = false;
    return () => {
      unmountedRef.current = true;
      if (handedOffRef.current) return;
      const uris = pendingCaptureRef.current
        ? [...photosRef.current, pendingCaptureRef.current]
        : photosRef.current;
      uris.forEach((uri) => {
        deleteAsync(uri, { idempotent: true }).catch(() => {});
      });
    };
  }, []);

  const handleCapture = useCallback(async () => {
    if (isCapturing || photos.length >= MAX_PHOTOS) return;
    setIsCapturing(true);

    try {
      if (!cameraRef.current) return;
      const photo = await cameraRef.current.takePicture();
      if (unmountedRef.current) {
        if (photo?.uri) {
          deleteAsync(photo.uri, { idempotent: true }).catch(() => {});
        }
        return;
      }
      if (photo?.uri) {
        pendingCaptureRef.current = photo.uri;
        // OCR failure here is non-fatal — the capture succeeded and the
        // server scan runs regardless (gallery picks have no OCR either).
        let ocrText: string | undefined;
        try {
          const ocrResult = await recognizeTextFromPhoto(photo.uri);
          ocrText = ocrResult.text || undefined;
        } catch (ocrError) {
          logger.error("receipt capture OCR failed (non-fatal):", ocrError);
        }
        haptics.impact(Haptics.ImpactFeedbackStyle.Medium);
        setPhotos((prev) => [...prev, photo.uri]);
        setOcrTexts((prev) => [...prev, ocrText]);
        pendingCaptureRef.current = null;
        AccessibilityInfo.announceForAccessibility(
          `Photo ${photos.length + 1} of ${MAX_PHOTOS} added`,
        );
      } else {
        Alert.alert("Capture failed", "Try again or pick from your gallery.");
      }
    } catch (error) {
      logger.error("handleCapture failed:", error);
      haptics.notification(Haptics.NotificationFeedbackType.Error);
      Alert.alert("Capture failed", "Try again or pick from your gallery.");
    } finally {
      setIsCapturing(false);
    }
  }, [isCapturing, photos.length, haptics]);

  const handlePickFromGallery = useCallback(async () => {
    const remaining = MAX_PHOTOS - photos.length;
    if (remaining <= 0) return;

    let result: ImagePicker.ImagePickerResult;
    try {
      result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        allowsMultipleSelection: true,
        selectionLimit: remaining,
        quality: 0.85,
      });
    } catch (error) {
      // e.g. photo-library permission denied — was an unhandled rejection.
      logger.error("receipt gallery picker failed:", error);
      Alert.alert(
        "Couldn't open your photos",
        "Check that OCRecipes can access your photo library, then try again.",
      );
      return;
    }

    if (!result.canceled && result.assets.length > 0) {
      haptics.impact(Haptics.ImpactFeedbackStyle.Medium);
      const galleryUris = result.assets.map((a) => a.uri).slice(0, remaining);
      setPhotos((prev) => [...prev, ...galleryUris]);
      // Gallery photos have no capture-time OCR available
      setOcrTexts((prev) => [...prev, ...galleryUris.map(() => undefined)]);
      const newTotal = photos.length + galleryUris.length;
      AccessibilityInfo.announceForAccessibility(
        galleryUris.length === 1
          ? `Photo ${newTotal} of ${MAX_PHOTOS} added`
          : `${galleryUris.length} photos added, ${newTotal} of ${MAX_PHOTOS}`,
      );
    }
  }, [photos.length, haptics]);

  const handleRemovePhoto = useCallback(
    (index: number) => {
      haptics.impact(Haptics.ImpactFeedbackStyle.Light);
      // Read via the ref (not `photos` directly) so this callback doesn't
      // need `photos` in its dependency array — the side effect runs once,
      // outside the setPhotos updater (updaters must stay pure).
      const removed = photosRef.current[index];
      if (removed) {
        deleteAsync(removed, { idempotent: true }).catch(() => {});
      }
      setPhotos((prev) => prev.filter((_, i) => i !== index));
      setOcrTexts((prev) => prev.filter((_, i) => i !== index));
    },
    [haptics],
  );

  const handleDone = useCallback(() => {
    if (photos.length === 0) return;
    haptics.impact(Haptics.ImpactFeedbackStyle.Medium);
    const definedOcrTexts = ocrTexts.filter(
      (t): t is string => typeof t === "string",
    );
    // Ownership of these files transfers to ReceiptReview — must be set
    // before replace() unmounts this screen and runs the cleanup effect.
    handedOffRef.current = true;
    navigation.replace("ReceiptReview", {
      photoUris: photos,
      ocrTexts: definedOcrTexts.length > 0 ? definedOcrTexts : undefined,
    });
  }, [photos, ocrTexts, haptics, navigation]);

  // Premium status unknown: neutral, with a retry when the fetch failed, so a
  // network blip never walls a paying user (audit 2026-10-29 M-crel-6).
  if (!isPremiumResolved) {
    return (
      <View
        accessibilityViewIsModal
        style={[styles.centered, { backgroundColor: theme.backgroundDefault }]}
      >
        {isPremiumStatusError ? (
          <EmptyState
            variant="temporary"
            icon="alert-circle"
            title="Couldn't check your plan"
            description="Check your connection and try again."
            actionLabel="Try Again"
            onAction={() => void refreshSubscription()}
            secondaryLabel="Go Back"
            onSecondaryAction={() => navigation.goBack()}
          />
        ) : (
          <>
            <ActivityIndicator size="large" color={theme.link} />
            <Pressable
              onPress={() => navigation.goBack()}
              style={styles.backLink}
              accessibilityRole="button"
              accessibilityLabel="Go back"
            >
              <ThemedText style={{ color: theme.link }}>Go Back</ThemedText>
            </Pressable>
          </>
        )}
      </View>
    );
  }

  // Permission states
  if (permissionLoading) {
    return (
      <View
        accessibilityViewIsModal
        style={[styles.centered, { backgroundColor: theme.backgroundDefault }]}
      >
        <ActivityIndicator size="large" color={theme.link} />
        <Pressable
          onPress={() => navigation.goBack()}
          style={styles.backLink}
          accessibilityRole="button"
          accessibilityLabel="Go back"
        >
          <ThemedText style={{ color: theme.link }}>Go Back</ThemedText>
        </Pressable>
      </View>
    );
  }

  if (permission?.status !== "granted") {
    return (
      <View
        accessibilityViewIsModal
        style={[
          styles.centered,
          { backgroundColor: theme.backgroundDefault, paddingTop: insets.top },
        ]}
      >
        <Feather name="camera-off" size={48} color={theme.textSecondary} />
        <ThemedText
          style={[styles.permissionText, { color: theme.textSecondary }]}
        >
          Camera permission is required to scan receipts
        </ThemedText>
        <Pressable
          onPress={() => {
            if (permission?.canAskAgain) {
              void requestPermission();
            } else {
              void Linking.openSettings();
            }
          }}
          style={[styles.permissionButton, { backgroundColor: theme.text }]}
          accessibilityRole="button"
          accessibilityLabel={
            permission?.canAskAgain
              ? "Grant camera permission"
              : "Open settings"
          }
        >
          <ThemedText
            style={[
              styles.permissionButtonText,
              { color: theme.backgroundRoot },
            ]}
          >
            {permission?.canAskAgain ? "Grant Permission" : "Open Settings"}
          </ThemedText>
        </Pressable>
        <Pressable
          onPress={() => navigation.goBack()}
          style={styles.backLink}
          accessibilityRole="button"
          accessibilityLabel="Go back"
        >
          <ThemedText style={{ color: theme.link }}>Go Back</ThemedText>
        </Pressable>
      </View>
    );
  }

  return (
    <View
      style={[styles.container, { backgroundColor: CameraColors.background }]}
      accessibilityViewIsModal
    >
      {/* Upgrade modal for free users */}
      {shouldShowUpgrade && (
        <UpgradeModal visible={true} onClose={() => navigation.goBack()} />
      )}

      {/* Camera */}
      {isFocused && isPremium && (
        <CameraView
          ref={cameraRef}
          style={StyleSheet.absoluteFill}
          facing="back"
          barcodeTypes={[]}
          isActive={isFocused}
        />
      )}

      {/* Top bar */}
      <View style={[styles.topBar, { paddingTop: insets.top + Spacing.sm }]}>
        <Pressable
          onPress={() => navigation.goBack()}
          accessibilityRole="button"
          accessibilityLabel="Close"
          style={styles.topButton}
        >
          <Feather name="x" size={24} color={CameraColors.text} />
        </Pressable>

        <ThemedText style={styles.topTitle}>Scan Receipt</ThemedText>

        {scanCount && (
          <View style={styles.scanCounter}>
            <ThemedText style={styles.scanCountText}>
              {scanCount.remaining} left
            </ThemedText>
          </View>
        )}
      </View>

      {/* Photo thumbnails strip */}
      {photos.length > 0 && (
        <View style={[styles.thumbnailStrip, { bottom: 160 + insets.bottom }]}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            {photos.map((uri, index) => (
              <View key={uri} style={styles.thumbnailWrapper}>
                <Image
                  source={{ uri }}
                  style={styles.thumbnail}
                  accessibilityLabel={`Receipt photo ${index + 1} of ${photos.length}`}
                />
                <Pressable
                  onPress={() => handleRemovePhoto(index)}
                  style={styles.removeBadge}
                  // 20×20 visual badge — hitSlop lifts the touch target past
                  // the WCAG 2.5.8 AA 24px floor without growing the badge.
                  hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
                  accessibilityRole="button"
                  accessibilityLabel={`Remove photo ${index + 1}`}
                >
                  <Feather name="x" size={14} color={CameraColors.text} />
                </Pressable>
              </View>
            ))}
          </ScrollView>
        </View>
      )}

      {/* Bottom controls */}
      <View
        style={[
          styles.bottomControls,
          { paddingBottom: insets.bottom + Spacing.md },
        ]}
      >
        {/* Gallery picker */}
        <Pressable
          onPress={handlePickFromGallery}
          style={styles.sideButton}
          accessibilityRole="button"
          accessibilityLabel="Pick from gallery"
          disabled={photos.length >= MAX_PHOTOS}
        >
          <Feather
            name="image"
            size={24}
            color={
              photos.length >= MAX_PHOTOS
                ? CameraColors.iconDisabled
                : CameraColors.text
            }
          />
        </Pressable>

        {/* Capture / Done */}
        {photos.length > 0 ? (
          <View style={styles.centerButtons}>
            {photos.length < MAX_PHOTOS && (
              <Pressable
                onPress={handleCapture}
                disabled={isCapturing}
                style={[styles.captureButton, styles.smallCapture]}
                accessibilityRole="button"
                accessibilityLabel="Take another photo"
              >
                {isCapturing ? (
                  <ActivityIndicator
                    size="small"
                    color={CameraColors.iconOnLight}
                  />
                ) : (
                  <Feather
                    name="camera"
                    size={20}
                    color={CameraColors.iconOnLight}
                  />
                )}
              </Pressable>
            )}
            <Pressable
              onPress={handleDone}
              style={[styles.doneButton, { backgroundColor: cameraTheme.text }]}
              accessibilityRole="button"
              accessibilityLabel={`Done with ${photos.length} photo${photos.length > 1 ? "s" : ""}`}
            >
              <ThemedText
                style={[styles.doneText, { color: cameraTheme.backgroundRoot }]}
              >
                Done ({photos.length})
              </ThemedText>
            </Pressable>
          </View>
        ) : (
          <Pressable
            onPress={handleCapture}
            disabled={isCapturing}
            style={styles.captureButton}
            accessibilityRole="button"
            accessibilityLabel="Take photo of receipt"
          >
            {isCapturing ? (
              <ActivityIndicator
                size="small"
                color={CameraColors.iconOnLight}
              />
            ) : (
              <View style={styles.captureInner} />
            )}
          </Pressable>
        )}

        {/* Photo count */}
        <View style={styles.sideButton}>
          <ThemedText style={styles.photoCount}>
            {photos.length}/{MAX_PHOTOS}
          </ThemedText>
        </View>
      </View>

      {/* Hint text */}
      <View style={[styles.hintContainer, { bottom: 100 + insets.bottom }]}>
        <ThemedText style={styles.hintText}>
          {photos.length === 0
            ? "Take a photo of your receipt"
            : photos.length < MAX_PHOTOS
              ? "Add another photo or tap Done"
              : "Tap Done to continue"}
        </ThemedText>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  centered: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    padding: Spacing.xl,
  },
  permissionText: {
    fontSize: 16,
    textAlign: "center",
    marginTop: Spacing.lg,
    marginBottom: Spacing.xl,
  },
  permissionButton: {
    paddingHorizontal: Spacing.xl,
    paddingVertical: Spacing.md,
    borderRadius: BorderRadius.md,
  },
  permissionButtonText: {
    fontSize: 16,
    fontFamily: FontFamily.semiBold,
  },
  backLink: {
    marginTop: Spacing.lg,
    padding: Spacing.sm,
  },
  topBar: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: Spacing.md,
    zIndex: 10,
  },
  topButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: CameraColors.overlayLight,
    justifyContent: "center",
    alignItems: "center",
  },
  topTitle: {
    color: CameraColors.text,
    fontSize: 17,
    fontFamily: FontFamily.semiBold,
    backgroundColor: CameraColors.overlayLight,
    paddingHorizontal: Spacing.sm,
    paddingVertical: 4,
    borderRadius: BorderRadius.sm,
    overflow: "hidden",
  },
  scanCounter: {
    backgroundColor: CameraColors.overlayMedium,
    paddingHorizontal: Spacing.sm,
    paddingVertical: 4,
    borderRadius: BorderRadius.sm,
  },
  scanCountText: {
    color: CameraColors.text,
    fontSize: 13,
  },
  thumbnailStrip: {
    position: "absolute",
    left: Spacing.md,
    right: Spacing.md,
    zIndex: 10,
  },
  thumbnailWrapper: {
    marginRight: Spacing.sm,
    position: "relative",
  },
  thumbnail: {
    width: 60,
    height: 80,
    borderRadius: BorderRadius.sm,
    borderWidth: 2,
    borderColor: CameraColors.text,
  },
  removeBadge: {
    position: "absolute",
    top: -6,
    right: -6,
    backgroundColor: CameraColors.overlayDark,
    borderRadius: 10,
    width: 20,
    height: 20,
    justifyContent: "center",
    alignItems: "center",
  },
  bottomControls: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-around",
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.lg,
    backgroundColor: CameraColors.overlayLight,
  },
  sideButton: {
    width: 48,
    height: 48,
    justifyContent: "center",
    alignItems: "center",
  },
  captureButton: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: CameraColors.text,
    justifyContent: "center",
    alignItems: "center",
    borderWidth: 4,
    borderColor: "rgba(255,255,255,0.5)",
  },
  captureInner: {
    width: 58,
    height: 58,
    borderRadius: 29,
    backgroundColor: CameraColors.text,
  },
  smallCapture: {
    width: 48,
    height: 48,
    borderRadius: 24,
    borderWidth: 3,
    marginRight: Spacing.md,
  },
  centerButtons: {
    flexDirection: "row",
    alignItems: "center",
  },
  doneButton: {
    paddingHorizontal: Spacing.xl,
    paddingVertical: Spacing.md,
    borderRadius: BorderRadius.full,
  },
  doneText: {
    fontSize: 16,
    fontFamily: FontFamily.bold,
  },
  photoCount: {
    color: CameraColors.text,
    fontSize: 14,
    fontFamily: FontFamily.semiBold,
  },
  hintContainer: {
    position: "absolute",
    left: 0,
    right: 0,
    alignItems: "center",
    zIndex: 10,
  },
  hintText: {
    color: CameraColors.text,
    fontSize: 14,
    backgroundColor: CameraColors.overlayMedium,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.xs,
    borderRadius: BorderRadius.full,
    overflow: "hidden",
  },
});
