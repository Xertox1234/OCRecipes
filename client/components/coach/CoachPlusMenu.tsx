import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Keyboard,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  View,
} from "react-native";
import { Feather } from "@expo/vector-icons";
import { useTheme } from "@/hooks/useTheme";
import { PressableScale } from "@/components/PressableScale";
import { ThemedText } from "@/components/ThemedText";
import { BorderRadius, FontFamily, Shadows, Spacing } from "@/constants/theme";
import type { PlusMenuItem } from "./coach-composer-utils";
import { followFor } from "./plus-menu-utils";

const ITEMS: Record<
  PlusMenuItem,
  { label: string; icon: React.ComponentProps<typeof Feather>["name"] }
> = {
  camera: { label: "Take a photo", icon: "camera" },
  library: { label: "Choose a photo", icon: "image" },
  scan: { label: "Scan a barcode", icon: "maximize" },
  "voice-call": { label: "Start a voice call", icon: "phone" },
};

interface Props {
  items: PlusMenuItem[];
  onSelect: (item: PlusMenuItem) => void;
  /** A turn is on its way, the mic is open or the chat is not in front:
   *  the menu stays shut, and closes if it was open. */
  disabled?: boolean;
}

/**
 * The "+" at the left of the Coach's message box (coach sheet slice 3, owner
 * pick C): the camera chooser's three sources, and the voice call when its
 * switch is on, in a small menu over the box. A four-item list does not fit
 * Android's three-button alert, so it is a menu of its own.
 */
export default function CoachPlusMenu({ items, onSelect, disabled }: Props) {
  const { theme } = useTheme();
  const [open, setOpen] = useState(false);
  // Where the "+" sits in the window, and the window's height, so the menu
  // opens just above it whatever the keyboard is doing.
  const [anchor, setAnchor] = useState<{ x: number; y: number } | null>(null);
  const [rootHeight, setRootHeight] = useState(0);
  const buttonRef = useRef<React.ComponentRef<typeof View>>(null);
  // iOS cannot present the camera or a picker while this menu is still
  // closing, so the pick waits for the close to finish there.
  const pendingRef = useRef<PlusMenuItem | null>(null);

  const measure = useCallback(() => {
    buttonRef.current?.measureInWindow?.((x: number, y: number) =>
      setAnchor({ x, y }),
    );
  }, []);

  useEffect(() => {
    if (!open) return;
    // The keyboard moves the box while the menu is open (Android drops it
    // when the menu takes focus): follow it until it settles.
    let cancel = followFor(measure);
    const refollow = () => {
      cancel();
      cancel = followFor(measure);
    };
    const subs = [
      Keyboard.addListener("keyboardDidShow", refollow),
      Keyboard.addListener("keyboardDidHide", refollow),
    ];
    return () => {
      cancel();
      subs.forEach((s) => s.remove());
    };
  }, [open, measure]);

  // Disabled while open (the sheet closed under it, a turn began): close.
  // Adjusted while rendering, React's pattern for state that follows a
  // prop. A pick already made still goes to the chat, whose send refuses
  // while it is busy.
  const [wasDisabled, setWasDisabled] = useState(!!disabled);
  if (!!disabled !== wasDisabled) {
    setWasDisabled(!!disabled);
    if (disabled) setOpen(false);
  }

  const firePending = () => {
    const item = pendingRef.current;
    pendingRef.current = null;
    if (item) onSelect(item);
  };

  const pick = (item: PlusMenuItem) => {
    pendingRef.current = item;
    setOpen(false);
    if (Platform.OS !== "ios") firePending();
  };

  return (
    <>
      {/* PressableScale takes no ref; the wrapper is what gets measured. */}
      <View ref={buttonRef} collapsable={false}>
        <PressableScale
          scaleTo={0.85}
          style={[
            styles.plus,
            {
              backgroundColor: theme.backgroundSecondary,
              opacity: disabled ? 0.5 : 1,
            },
          ]}
          onPress={() => {
            if (disabled) return;
            // Measure first, so the menu never draws at last time's spot
            // (the keyboard may have moved the box since).
            const node = buttonRef.current;
            if (node?.measureInWindow) {
              node.measureInWindow((x: number, y: number) => {
                setAnchor({ x, y });
                setOpen(true);
              });
            } else {
              setOpen(true);
            }
          }}
          disabled={disabled}
          accessibilityRole="button"
          accessibilityLabel="Add a photo or scan"
          accessibilityHint={
            items.includes("voice-call")
              ? "Take or choose a photo, scan a barcode, or start a voice call"
              : "Take or choose a photo, or scan a barcode, for the Coach"
          }
          accessibilityState={{ disabled: !!disabled, expanded: open }}
        >
          <Feather
            name="plus"
            size={20}
            color={theme.text}
            accessible={false}
          />
        </PressableScale>
      </View>
      <Modal
        visible={open}
        transparent
        animationType="fade"
        onRequestClose={() => setOpen(false)}
        onDismiss={firePending}
        statusBarTranslucent
      >
        <View
          style={styles.root}
          onLayout={(e) => setRootHeight(e.nativeEvent.layout.height)}
        >
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => setOpen(false)}
            accessibilityRole="button"
            accessibilityLabel="Close menu"
          />
          <View
            accessibilityRole="menu"
            accessibilityLabel="Add"
            style={[
              styles.menu,
              {
                backgroundColor: theme.surface,
                borderColor: theme.border,
              },
              anchor && rootHeight > 0
                ? { left: anchor.x, bottom: rootHeight - anchor.y + Spacing.sm }
                : styles.menuFallback,
            ]}
          >
            {items.map((item) => (
              <Pressable
                key={item}
                onPress={() => pick(item)}
                accessibilityRole="menuitem"
                accessibilityLabel={ITEMS[item].label}
                style={({ pressed }) => [
                  styles.item,
                  pressed && { backgroundColor: theme.backgroundSecondary },
                ]}
              >
                <Feather
                  name={ITEMS[item].icon}
                  size={20}
                  color={theme.text}
                  accessible={false}
                />
                <ThemedText style={styles.itemText}>
                  {ITEMS[item].label}
                </ThemedText>
              </Pressable>
            ))}
          </View>
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  // A filled circle, so the "+" reads as a control inside the field.
  plus: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
  },
  root: { flex: 1 },
  menu: {
    position: "absolute",
    minWidth: 240,
    padding: Spacing.xs,
    borderRadius: BorderRadius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    ...Shadows.medium,
  },
  // Before the first measure: bottom left, over the message box.
  menuFallback: { left: Spacing.md, bottom: Spacing["5xl"] },
  item: {
    minHeight: 48,
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.md,
    paddingHorizontal: Spacing.md,
    borderRadius: BorderRadius.md,
  },
  itemText: { fontSize: 16, fontFamily: FontFamily.regular },
});
