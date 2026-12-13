import { useSheetWidthStyle } from "@/hooks/useContentWidth";
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  AccessibilityInfo,
  StyleSheet,
  View,
  Pressable,
  useWindowDimensions,
  type ViewProps,
} from "react-native";
import {
  BottomSheetModal,
  BottomSheetBackdrop,
  BottomSheetScrollView,
} from "@gorhom/bottom-sheet";
import type { BottomSheetBackdropProps } from "@gorhom/bottom-sheet";
import { Feather } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ImpactFeedbackStyle, NotificationFeedbackType } from "expo-haptics";

import { ThemedText } from "@/components/ThemedText";
import { useTheme } from "@/hooks/useTheme";
import { useHaptics } from "@/hooks/useHaptics";
import { useAccessibility } from "@/hooks/useAccessibility";
import { useSheetBackHandler } from "@/hooks/useSheetBackHandler";
import {
  Spacing,
  BorderRadius,
  FontFamily,
  withOpacity,
} from "@/constants/theme";
import {
  getConfirmButtonStyle,
  getCancelButtonStyle,
  getDefaultLabels,
} from "./confirmation-modal-utils";

export interface ConfirmOptions {
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  onConfirm: () => void;
  onCancel?: () => void;
  destructive?: boolean;
}

/**
 * The hiding-prop pair a host screen spreads onto its OWN behind-content
 * (never onto `<ConfirmationModal />` itself) while the sheet is presented,
 * so TalkBack/VoiceOver can't reach it. `ConfirmationModal` renders through a
 * `@gorhom/bottom-sheet` PORTAL, not as a literal view-tree descendant of the
 * host's content — see the 2026-03-25 LEARNINGS entry ("VoiceOver cannot
 * reach the bottom sheet" when it was placed as a sibling outside the host's
 * `accessibilityViewIsModal` container) — so the sibling-scoped
 * `accessibilityViewIsModal` can't be relied on here the way
 * docs/solutions/conventions/in-screen-overlay-needs-android-focus-trap-2026-06-22.md
 * generally recommends for in-screen overlays. It's also moot on iOS
 * regardless: `BottomSheetModal` has no rest-spread, so a prop passed to it
 * is silently dropped (the removed `accessibilityViewIsModal` prop — see the
 * file header comment below). `accessibilityElementsHidden` on the
 * behind-content is therefore the ONLY iOS trap available for this
 * component, which is why both props are applied together here rather than
 * "completing a pair" the convention doc otherwise warns against.
 */
type BehindContentA11yProps = Pick<
  ViewProps,
  "accessibilityElementsHidden" | "importantForAccessibility"
>;

/**
 * Hook providing a themed confirmation bottom sheet.
 *
 * Usage:
 * ```
 * const { confirm, ConfirmationModal, behindContentA11yProps } = useConfirmationModal();
 * confirm({ title: "Delete?", message: "...", onConfirm: () => {} });
 * // Spread behindContentA11yProps onto the screen's own top-level content
 * // (never onto <ConfirmationModal />) so it's hidden from screen readers
 * // while the sheet is presented:
 * <FlatList {...behindContentA11yProps} ... />
 * // render <ConfirmationModal /> once at bottom of JSX
 * ```
 */
export function useConfirmationModal() {
  const sheetRef = useRef<BottomSheetModal>(null);
  const optionsRef = useRef<ConfirmOptions | null>(null);
  const announceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // ConfirmationModalInner registers its own state setter here. confirm()
  // pushes the new options into Inner's state directly, because a host
  // re-render does NOT reach Inner: a host compiled by React Compiler caches
  // `<ConfirmationModal />` on its never-changing identity, so Inner reading
  // optionsRef during render showed a blank sheet on every compiled host.
  // See docs/solutions/logic-errors/hook-returned-stable-component-reading-ref-goes-blank-under-compiled-host-2026-10-01.md
  const optionsSetterRef = useRef<((o: ConfirmOptions) => void) | null>(null);
  const [isOpen, setIsOpen] = useState(false);

  const confirm = useCallback((opts: ConfirmOptions) => {
    optionsRef.current = opts;
    optionsSetterRef.current?.(opts);
    setIsOpen(true);
    sheetRef.current?.present();
    // Announce the sheet's purpose on open — same pattern and rationale as
    // UpgradeModal: without it the only screen-reader feedback is the present
    // focus shift, with no context for why the sheet appeared. This matters
    // doubly here since the sheet replaced native Alert.alert call sites
    // (issue #908), whose title/message the OS read aloud for free. Delayed
    // ~500ms (past the slide-present animation) so iOS VoiceOver doesn't
    // swallow it mid screen-change; cleared on dismiss (ConfirmationModalInner)
    // and unmount so a sheet closed within the delay stays silent.
    if (announceTimerRef.current) clearTimeout(announceTimerRef.current);
    announceTimerRef.current = setTimeout(() => {
      AccessibilityInfo.announceForAccessibility(
        `${opts.title}. ${opts.message}`,
      );
    }, 500);
  }, []);

  useEffect(
    () => () => {
      if (announceTimerRef.current) clearTimeout(announceTimerRef.current);
    },
    [],
  );

  // Confirmed closed only once the sheet's own onDismiss fires (post
  // close-animation) — mirrors useSheetBackHandler's bias toward "still
  // open" through the close animation rather than racing ahead of what the
  // user still sees on screen. Stable identity ([] via useCallback) so it
  // never invalidates the ConfirmationModal useMemo below.
  const handleClosed = useCallback(() => {
    setIsOpen(false);
  }, []);

  // Stable component identity — never changes, so the sheet is never
  // remounted. Because of that, a compiled host never re-renders it either:
  // everything Inner draws must come from Inner's own state (see
  // optionsSetterRef above), never from a ref read during render.
  const ConfirmationModal = useMemo(
    () =>
      function StableConfirmationModal() {
        return (
          <ConfirmationModalInner
            sheetRef={sheetRef}
            optionsRef={optionsRef}
            announceTimerRef={announceTimerRef}
            optionsSetterRef={optionsSetterRef}
            onClosed={handleClosed}
          />
        );
      },
    [handleClosed],
  );

  const behindContentA11yProps: BehindContentA11yProps = isOpen
    ? {
        accessibilityElementsHidden: true,
        importantForAccessibility: "no-hide-descendants",
      }
    : { accessibilityElementsHidden: false, importantForAccessibility: "auto" };

  // `isOpen` is also returned so hosts whose header is rendered by a
  // navigator (a sibling `behindContentA11yProps` structurally cannot reach —
  // see todos/archive/P2-2026-09-05-confirmation-sheet-lacks-android-talkback-focus-trap.md)
  // can drive `navigation.setOptions()` from it to trap the header's own
  // back/close control while the sheet is presented.
  return { confirm, ConfirmationModal, behindContentA11yProps, isOpen };
}

// --- Inner component ---

interface ConfirmationModalInnerProps {
  sheetRef: React.RefObject<BottomSheetModal | null>;
  optionsRef: React.RefObject<ConfirmOptions | null>;
  announceTimerRef: React.RefObject<ReturnType<typeof setTimeout> | null>;
  optionsSetterRef: React.RefObject<((o: ConfirmOptions) => void) | null>;
  onClosed: () => void;
}

/**
 * How tall the sheet may grow: most of the screen, not a fixed height. A fixed
 * 350pt cut the health-consent prompt's buttons off below the screen (the
 * wording needs about 400pt at the default text size).
 */
export function getConfirmationSheetMaxHeight(windowHeight: number): number {
  return Math.round(windowHeight * 0.85);
}

function ConfirmationModalInner({
  sheetRef,
  optionsRef,
  announceTimerRef,
  optionsSetterRef,
  onClosed,
}: ConfirmationModalInnerProps) {
  // What the sheet draws. Set by confirm() through optionsSetterRef; the
  // catch-up read covers a confirm() that ran before this effect registered
  // the setter. Callbacks below still read optionsRef at tap time.
  const [options, setOptions] = useState<ConfirmOptions | null>(null);
  useEffect(() => {
    optionsSetterRef.current = setOptions;
    if (optionsRef.current) setOptions(optionsRef.current);
    return () => {
      optionsSetterRef.current = null;
    };
  }, [optionsRef, optionsSetterRef]);
  const { theme } = useTheme();
  const haptics = useHaptics();
  const { reducedMotion } = useAccessibility();
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const isActioning = useRef(false);

  const destructive = options?.destructive ?? false;
  const defaults = getDefaultLabels(destructive);
  const confirmLabel = options?.confirmLabel ?? defaults.confirmLabel;
  const cancelLabel = options?.cancelLabel ?? defaults.cancelLabel;
  const confirmStyle = getConfirmButtonStyle(destructive, theme);
  const cancelStyle = getCancelButtonStyle(theme);

  const handleDismiss = useCallback(() => {
    // A sheet dismissed within the announce delay stays silent — see the
    // announce comment in useConfirmationModal's confirm().
    if (announceTimerRef.current) {
      clearTimeout(announceTimerRef.current);
      announceTimerRef.current = null;
    }
    if (!isActioning.current) {
      optionsRef.current?.onCancel?.();
    }
    isActioning.current = false;
    onClosed();
  }, [optionsRef, announceTimerRef, onClosed]);

  // Imperative host — see useSheetBackHandler's JSDoc for onSheetChange/onSheetAnimate semantics.
  const { onSheetChange, onSheetAnimate } = useSheetBackHandler(sheetRef);

  const handleConfirm = useCallback(() => {
    if (isActioning.current) return;
    isActioning.current = true;

    if (optionsRef.current?.destructive) {
      haptics.notification(NotificationFeedbackType.Warning);
    } else {
      haptics.impact(ImpactFeedbackStyle.Medium);
    }

    optionsRef.current?.onConfirm();
    sheetRef.current?.dismiss();
  }, [haptics, optionsRef, sheetRef]);

  const handleCancel = useCallback(() => {
    if (isActioning.current) return;
    sheetRef.current?.dismiss();
  }, [sheetRef]);

  const renderBackdrop = useCallback(
    (props: BottomSheetBackdropProps) => (
      <BottomSheetBackdrop
        {...props}
        appearsOnIndex={0}
        disappearsOnIndex={-1}
        opacity={0.35}
        pressBehavior="close"
      />
    ),
    [],
  );

  const animationConfigs = reducedMotion ? { duration: 0 } : undefined;

  const sheetWidthStyle = useSheetWidthStyle();

  return (
    <BottomSheetModal
      ref={sheetRef}
      style={sheetWidthStyle}
      enableDynamicSizing
      maxDynamicContentSize={getConfirmationSheetMaxHeight(windowHeight)}
      backdropComponent={renderBackdrop}
      onDismiss={handleDismiss}
      onChange={onSheetChange}
      onAnimate={onSheetAnimate}
      // @gorhom/bottom-sheet defaults accessible=true + accessibilityLabel
      // "Bottom Sheet" on the DraggableView that WRAPS these children. On
      // new-arch Fabric that makes the wrapper an accessibility LEAF
      // (isAccessibilityElement=YES), so VoiceOver — and Maestro's iOS driver —
      // see one opaque "Bottom Sheet" element and the title/message/buttons
      // (incl. their testIDs) become unreachable. accessible={false} keeps the
      // children individually exposed. MUST be `false`, not `null`: gorhom does
      // `_providedAccessible ?? undefined`, so null re-defaults to true.
      // (issue #908; verified on device — ConfirmationModal.test.tsx pins it.)
      accessible={false}
      // NOTE: `accessibilityViewIsModal` was here but @gorhom/bottom-sheet's
      // BottomSheet has no rest-spread, so it was silently dropped — a no-op /
      // false focus-trap assurance. The real cross-platform focus trap is the
      // `behindContentA11yProps` hiding-prop pair (see the JSDoc above
      // useConfirmationModal) that hosts spread onto their OWN content —
      // this element never regains that prop itself.
      handleIndicatorStyle={{ display: "none" }}
      backgroundStyle={{ backgroundColor: theme.backgroundDefault }}
      animationConfigs={animationConfigs}
    >
      {/* A scroll view, so text taller than the cap (largest text sizes) still
          reaches the buttons. */}
      <BottomSheetScrollView testID="confirmation-modal-scroll" bounces={false}>
        <View
          style={[
            styles.content,
            { paddingBottom: Math.max(insets.bottom, Spacing.lg) },
          ]}
        >
          {/* Drag indicator */}
          <View
            style={[
              styles.dragIndicator,
              { backgroundColor: withOpacity(theme.text, 0.2) },
            ]}
          />

          {/* Warning icon (destructive only) — decorative: it repeats nothing
              beyond the title/message that follow, so hide it from the a11y
              tree with the full container pair (a bare accessible={false}
              leaves the subtree in Android's tree). */}
          {destructive && (
            <View
              style={styles.iconContainer}
              testID="confirmation-modal-destructive-icon"
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
            >
              <Feather name="alert-triangle" size={28} color={theme.error} />
            </View>
          )}

          {/* Title */}
          <ThemedText type="h4" style={styles.title} accessibilityRole="header">
            {options?.title ?? ""}
          </ThemedText>

          {/* Message */}
          <ThemedText
            type="body"
            style={[styles.message, { color: theme.textSecondary }]}
          >
            {options?.message ?? ""}
          </ThemedText>

          {/* Button row */}
          <View style={styles.buttonRow}>
            <Pressable
              onPress={handleCancel}
              accessibilityRole="button"
              accessibilityLabel={cancelLabel}
              style={[
                styles.button,
                { backgroundColor: cancelStyle.backgroundColor },
              ]}
            >
              <ThemedText
                type="body"
                style={[styles.buttonText, { color: cancelStyle.textColor }]}
              >
                {cancelLabel}
              </ThemedText>
            </Pressable>

            <Pressable
              onPress={handleConfirm}
              accessibilityRole="button"
              accessibilityLabel={confirmLabel}
              style={[
                styles.button,
                { backgroundColor: confirmStyle.backgroundColor },
              ]}
            >
              <ThemedText
                type="body"
                style={[styles.buttonText, { color: confirmStyle.textColor }]}
              >
                {confirmLabel}
              </ThemedText>
            </Pressable>
          </View>
        </View>
      </BottomSheetScrollView>
    </BottomSheetModal>
  );
}

const styles = StyleSheet.create({
  content: {
    paddingHorizontal: Spacing.xl,
    paddingTop: Spacing.sm,
    alignItems: "center",
  },
  dragIndicator: {
    width: 36,
    height: 4,
    borderRadius: 2,
    marginBottom: Spacing.lg,
  },
  iconContainer: {
    marginBottom: Spacing.md,
  },
  title: {
    fontFamily: FontFamily.semiBold,
    fontSize: 18,
    textAlign: "center",
    marginBottom: Spacing.sm,
  },
  message: {
    fontSize: 15,
    textAlign: "center",
    marginBottom: Spacing["2xl"],
    lineHeight: 22,
  },
  buttonRow: {
    flexDirection: "row",
    gap: Spacing.md,
    width: "100%",
  },
  button: {
    flex: 1,
    height: Spacing.buttonHeight,
    borderRadius: BorderRadius.button,
    alignItems: "center",
    justifyContent: "center",
  },
  buttonText: {
    fontFamily: FontFamily.semiBold,
    fontWeight: "600",
  },
});
