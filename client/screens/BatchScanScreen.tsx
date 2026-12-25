import React, { useCallback, useEffect, useState } from "react";
import {
  View,
  Pressable,
  Text,
  StyleSheet,
  AccessibilityInfo,
  Linking,
  Platform,
} from "react-native";
import { Feather } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { useNavigation, useIsFocused } from "@react-navigation/native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withTiming,
  cancelAnimation,
} from "react-native-reanimated";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";

import { CameraView, useCameraPermissions, useCamera } from "@/camera";
import { useConfirmationModal } from "@/components/ConfirmationModal";
import { useBatchScan } from "@/context/BatchScanContext";
import { useCameraTheme } from "@/hooks/useCameraTheme";
import { useTheme } from "@/hooks/useTheme";
import { useHaptics } from "@/hooks/useHaptics";
import { usePremiumCamera } from "@/hooks/usePremiumFeatures";
import { isValidBarcode } from "@shared/constants/classification";
import {
  withOpacity,
  Spacing,
  BorderRadius,
  FontFamily,
} from "@/constants/theme";
import type { RootStackParamList } from "@/navigation/RootStackNavigator";

type BatchScanNavProp = NativeStackNavigationProp<
  RootStackParamList,
  "BatchScan"
>;

const MAX_ITEMS = 50;

export default function BatchScanScreen() {
  const navigation = useNavigation<BatchScanNavProp>();
  const isFocused = useIsFocused();
  const insets = useSafeAreaInsets();
  const { theme } = useTheme();
  const cameraTheme = useCameraTheme();
  const haptics = useHaptics();
  const { confirm, ConfirmationModal, behindContentA11yProps } =
    useConfirmationModal();
  const { permission, requestPermission } = useCameraPermissions();
  const { availableBarcodeTypes } = usePremiumCamera();

  const {
    itemCount,
    startSession,
    addItemAndLookup,
    incrementQuantity,
    clearSession,
  } = useBatchScan();

  // Announcement cadence tracking
  const announcementCountRef = React.useRef(0);

  // Local animated toast
  const toastOpacity = useSharedValue(0);
  const [toastText, setToastText] = useState("");

  const toastAnimatedStyle = useAnimatedStyle(() => ({
    opacity: toastOpacity.value,
  }));

  const showScanToast = useCallback(
    (message: string) => {
      setToastText(message);
      cancelAnimation(toastOpacity);
      toastOpacity.set(1);
      toastOpacity.set(withTiming(0, { duration: 1500 }));
    },
    [toastOpacity],
  );

  // Barcode scanned handler
  const onBarcodeScanned = useCallback(
    (result: { data: string }, isRepeat?: boolean) => {
      if (!isValidBarcode(result.data)) return;
      if (itemCount >= MAX_ITEMS) return;

      haptics.impact(Haptics.ImpactFeedbackStyle.Light);

      if (isRepeat) {
        incrementQuantity(result.data);
        showScanToast("Quantity increased");

        // Announce duplicate
        AccessibilityInfo.announceForAccessibility(
          "Item already scanned. Quantity increased.",
        );
      } else {
        addItemAndLookup(result.data);
        announcementCountRef.current++;
        const count = announcementCountRef.current;
        // The count badge's polite live region speaks the new count on
        // Android, so these count announces are iOS-only (no double read).
        const announceCount = (message: string) => {
          if (Platform.OS === "ios") {
            AccessibilityInfo.announceForAccessibility(message);
          }
        };

        if (count >= MAX_ITEMS) {
          showScanToast(`Maximum ${MAX_ITEMS} items reached`);
          announceCount(
            `Maximum ${MAX_ITEMS} items reached. Tap Done to review.`,
          );
        } else {
          showScanToast(`Item #${count} scanned`);

          // Announce 1st, then every 5th
          if (count === 1) {
            announceCount(`First item scanned. ${count} item total.`);
          } else if (count % 5 === 0) {
            announceCount(`${count} items scanned.`);
          }
        }
      }
    },
    [itemCount, haptics, incrementQuantity, addItemAndLookup, showScanToast],
  );

  const { cameraRef, handleBarcodeScanned, resetScanning } = useCamera({
    onBarcodeScanned,
    batch: true,
    debounceMs: 2000,
  });

  // Start session on mount. Also reset the scan debounce Map so stale
  // timestamps from a previous session don't suppress re-scans on fast refresh.
  useEffect(() => {
    startSession();
    resetScanning();
    announcementCountRef.current = 0;
  }, [startSession, resetScanning]);

  // Back gesture interception
  useEffect(() => {
    const unsubscribe = navigation.addListener("beforeRemove", (e) => {
      if (itemCount === 0) return;

      // beforeRemove fires for ANY removal action, including our own
      // "Done" replace to BatchSummary — that forward navigation must not
      // trigger the discard guard (it reads the session it would clear).
      // Narrowed to the known-safe target so a future redirect-style
      // REPLACE doesn't silently bypass the guard.
      const { action } = e.data;
      if (
        action.type === "REPLACE" &&
        typeof action.payload === "object" &&
        action.payload !== null &&
        "name" in action.payload &&
        (action.payload as { name?: unknown }).name === "BatchSummary"
      ) {
        return;
      }

      e.preventDefault();
      confirm({
        title: "Discard scanned items?",
        message: `You have ${itemCount} item${itemCount !== 1 ? "s" : ""}. Discard and leave?`,
        confirmLabel: "Discard",
        cancelLabel: "Keep Scanning",
        destructive: true,
        onConfirm: () => {
          clearSession();
          navigation.dispatch(action);
        },
      });
    });

    return unsubscribe;
  }, [navigation, itemCount, clearSession, confirm]);

  // Handle "Done" press
  const handleDone = useCallback(() => {
    haptics.notification(Haptics.NotificationFeedbackType.Success);
    navigation.replace("BatchSummary");
  }, [navigation, haptics]);

  // Handle close
  const handleClose = useCallback(() => {
    navigation.goBack();
  }, [navigation]);

  // Request permission on mount. Dep on the status primitive keeps this
  // effect keyed to the OS state transition rather than object identity.
  // Auto-request only the re-askable state: the hook derives "undetermined"
  // from V5's persisted canRequestPermission, so iOS/permanent denials read
  // "denied" here and are never auto-requested. (An Android soft denial —
  // no "don't ask again" — persists as re-askable, so it IS re-requested on
  // mount; the OS permits that and screen entry is a user gesture.)
  const permissionStatus = permission?.status;
  useEffect(() => {
    if (permissionStatus === "undetermined") {
      void requestPermission();
    }
  }, [permissionStatus, requestPermission]);

  if (permission?.status !== "granted") {
    return (
      <View
        style={[styles.container, { backgroundColor: theme.backgroundRoot }]}
        accessibilityViewIsModal
      >
        <Text style={[styles.permissionText, { color: theme.text }]}>
          Camera permission is required for batch scanning.
        </Text>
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
          <Text
            style={[
              styles.permissionButtonText,
              { color: theme.backgroundRoot },
            ]}
          >
            {permission?.canAskAgain ? "Grant Permission" : "Open Settings"}
          </Text>
        </Pressable>
        <Pressable
          onPress={() => navigation.goBack()}
          style={styles.closeLink}
          accessibilityRole="button"
          accessibilityLabel="Go back"
        >
          <Text style={{ color: theme.link }}>Go Back</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <View style={styles.container} accessibilityViewIsModal>
      {/* Camera — wrapped in View with accessible={false} to keep VoiceOver off the preview */}
      <View accessible={false} style={StyleSheet.absoluteFill}>
        <CameraView
          ref={cameraRef}
          style={StyleSheet.absoluteFill}
          barcodeTypes={availableBarcodeTypes}
          isActive={isFocused && itemCount < MAX_ITEMS}
          onBarcodeScanned={handleBarcodeScanned}
        />
      </View>

      {/* Close button (top-left) */}
      <Pressable
        onPress={handleClose}
        style={[
          styles.closeButton,
          {
            top: insets.top + Spacing.sm,
            backgroundColor: withOpacity(theme.backgroundRoot, 0.7),
          },
        ]}
        accessibilityRole="button"
        accessibilityLabel="Close batch scan"
        hitSlop={12}
        {...behindContentA11yProps}
      >
        <Feather name="x" size={24} color={theme.text} />
      </Pressable>

      {/* Count badge (top-right) */}
      {itemCount > 0 && (
        <View
          style={[
            styles.countBadge,
            {
              top: insets.top + Spacing.sm,
              backgroundColor: withOpacity(theme.backgroundRoot, 0.85),
            },
          ]}
          accessibilityRole="text"
          accessibilityLabel={`${itemCount} item${itemCount !== 1 ? "s" : ""} scanned`}
          accessibilityLiveRegion="polite"
          {...behindContentA11yProps}
        >
          <Feather
            name="layers"
            size={16}
            color={theme.link}
            style={styles.countIcon}
          />
          <Text style={[styles.countText, { color: theme.text }]}>
            {itemCount}
          </Text>
        </View>
      )}

      {/* Local toast (bottom center) */}
      <Animated.View
        style={[
          styles.toast,
          toastAnimatedStyle,
          {
            bottom: insets.bottom + 120,
            backgroundColor: withOpacity(theme.backgroundRoot, 0.85),
          },
        ]}
        pointerEvents="none"
        {...behindContentA11yProps}
      >
        <Text style={[styles.toastText, { color: theme.text }]}>
          {toastText}
        </Text>
      </Animated.View>

      {/* Done button (bottom-right) - shown after first scan */}
      {itemCount > 0 && (
        <Pressable
          onPress={handleDone}
          style={[
            styles.doneButton,
            {
              bottom: insets.bottom + Spacing.xl,
              backgroundColor: cameraTheme.text,
            },
          ]}
          accessibilityRole="button"
          accessibilityLabel={`Done, review ${itemCount} scanned item${itemCount !== 1 ? "s" : ""}`}
          {...behindContentA11yProps}
        >
          <Text
            style={[styles.doneText, { color: cameraTheme.backgroundRoot }]}
          >
            Done ({itemCount})
          </Text>
          <Feather
            name="arrow-right"
            size={18}
            color={cameraTheme.backgroundRoot}
          />
        </Pressable>
      )}

      {/* Max items reached overlay */}
      {itemCount >= MAX_ITEMS && (
        <View
          style={[
            styles.maxOverlay,
            {
              bottom: insets.bottom + 80,
              backgroundColor: withOpacity(theme.backgroundRoot, 0.9),
            },
          ]}
          {...behindContentA11yProps}
        >
          <Text style={[styles.maxText, { color: theme.text }]}>
            Maximum {MAX_ITEMS} items reached
          </Text>
        </View>
      )}
      <ConfirmationModal />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#000", // hardcoded
  },
  permissionText: {
    fontSize: 16,
    textAlign: "center",
    marginHorizontal: Spacing.xl,
    marginTop: 200,
  },
  permissionButton: {
    marginTop: Spacing.lg,
    marginHorizontal: Spacing.xl,
    paddingVertical: Spacing.md,
    borderRadius: BorderRadius.lg,
    alignItems: "center",
  },
  permissionButtonText: {
    fontSize: 16,
    fontFamily: FontFamily.semiBold,
  },
  closeLink: {
    marginTop: Spacing.lg,
    padding: Spacing.sm,
  },
  closeButton: {
    position: "absolute",
    left: Spacing.md,
    width: 44,
    height: 44,
    borderRadius: BorderRadius.full,
    justifyContent: "center",
    alignItems: "center",
    zIndex: 10,
  },
  countBadge: {
    position: "absolute",
    right: Spacing.md,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    borderRadius: BorderRadius.full,
    zIndex: 10,
  },
  countIcon: {
    marginRight: Spacing.xs,
  },
  countText: {
    fontSize: 16,
    fontFamily: FontFamily.bold,
  },
  toast: {
    position: "absolute",
    alignSelf: "center",
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.sm,
    borderRadius: BorderRadius.full,
  },
  toastText: {
    fontSize: 14,
    fontFamily: FontFamily.medium,
  },
  doneButton: {
    position: "absolute",
    right: Spacing.lg,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.md,
    borderRadius: BorderRadius.full,
    gap: Spacing.xs,
  },
  doneText: {
    fontSize: 16,
    fontFamily: FontFamily.semiBold,
  },
  maxOverlay: {
    position: "absolute",
    alignSelf: "center",
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.sm,
    borderRadius: BorderRadius.lg,
  },
  maxText: {
    fontSize: 14,
    fontFamily: FontFamily.semiBold,
  },
});
