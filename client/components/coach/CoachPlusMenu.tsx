import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  AccessibilityInfo,
  BackHandler,
  Pressable,
  StyleSheet,
  View,
  findNodeHandle,
} from "react-native";
import { Feather } from "@expo/vector-icons";
import { useTheme } from "@/hooks/useTheme";
import { PressableScale } from "@/components/PressableScale";
import { ThemedText } from "@/components/ThemedText";
import { BorderRadius, FontFamily, Shadows, Spacing } from "@/constants/theme";
import type { PlusMenuItem } from "./coach-composer-utils";

const ITEMS: Record<
  PlusMenuItem,
  { label: string; icon: React.ComponentProps<typeof Feather>["name"] }
> = {
  camera: { label: "Take a photo", icon: "camera" },
  library: { label: "Choose a photo", icon: "image" },
  scan: { label: "Scan a barcode", icon: "maximize" },
  "voice-call": { label: "Start a voice call", icon: "phone" },
};

type ButtonRef = React.RefObject<React.ComponentRef<typeof View> | null>;

/**
 * The "+" menu's open state, shared by the button in the message box and the
 * menu the chat draws over its messages.
 *
 * `disabled`: a turn is on its way, the mic is open or the chat is not in
 * front, so the menu stays shut, and closes if it was open.
 */
export function usePlusMenu(disabled?: boolean) {
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<React.ComponentRef<typeof View>>(null);
  // Closed in place (outside tap, back, second tap): a screen reader goes
  // back to the "+", not to a menu that just went away. A pick moves on to
  // the camera or picker instead.
  const restoreFocus = useRef(false);

  // Adjusted while rendering, React's pattern for state that follows a
  // prop. A pick already made still goes to the chat, whose send refuses
  // while it is busy.
  const [wasDisabled, setWasDisabled] = useState(!!disabled);
  if (!!disabled !== wasDisabled) {
    setWasDisabled(!!disabled);
    if (disabled) setOpen(false);
  }

  const toggle = useCallback(() => {
    if (disabled) return;
    setOpen((was) => {
      if (was) restoreFocus.current = true;
      return !was;
    });
  }, [disabled]);

  const close = useCallback((opts?: { picked?: boolean }) => {
    restoreFocus.current = !opts?.picked;
    setOpen(false);
  }, []);

  useEffect(() => {
    if (open || !restoreFocus.current) return;
    restoreFocus.current = false;
    const node = buttonRef.current ? findNodeHandle(buttonRef.current) : null;
    if (node) AccessibilityInfo.setAccessibilityFocus(node);
  }, [open]);

  return { open, toggle, close, buttonRef };
}

interface ButtonProps {
  items: PlusMenuItem[];
  open: boolean;
  onToggle: () => void;
  buttonRef: ButtonRef;
  disabled?: boolean;
}

/**
 * The "+" at the left of the Coach's message box (coach sheet slice 3, owner
 * pick C). A second tap closes the menu, since the menu's backdrop covers the
 * messages but not the box.
 */
export function CoachPlusButton({
  items,
  open,
  onToggle,
  buttonRef,
  disabled,
}: ButtonProps) {
  const { theme } = useTheme();
  return (
    // PressableScale takes no ref; the wrapper is what gets focus back.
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
        onPress={onToggle}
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
        <Feather name="plus" size={20} color={theme.text} accessible={false} />
      </PressableScale>
    </View>
  );
}

interface MenuProps {
  open: boolean;
  items: PlusMenuItem[];
  onSelect: (item: PlusMenuItem) => void;
  onClose: (opts?: { picked?: boolean }) => void;
}

/**
 * The "+" menu: the camera chooser's three sources, and the voice call when
 * its switch is on. A four-item list does not fit Android's three-button
 * alert, so it is a menu of its own.
 *
 * The chat draws it over its messages, pinned to their bottom edge, which is
 * the message box's top edge wherever the keyboard puts it. It is not a
 * Modal: a Modal is a window of its own, and taking it closed the keyboard
 * (owner's Samsung, 2026-12-15: the keyboard should stay up).
 */
export default function CoachPlusMenu({
  open,
  items,
  onSelect,
  onClose,
}: MenuProps) {
  const { theme } = useTheme();
  const menuRef = useRef<React.ComponentRef<typeof View>>(null);

  // Android back closes the menu before it closes the sheet: listeners run
  // newest first, and this one exists only while the menu is open. With the
  // keyboard up, the first back still closes the keyboard (the system's).
  useEffect(() => {
    if (!open) return undefined;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      onClose();
      return true;
    });
    return () => sub.remove();
  }, [open, onClose]);

  // A screen reader starts on the menu it just opened.
  useEffect(() => {
    if (!open) return;
    const node = menuRef.current ? findNodeHandle(menuRef.current) : null;
    if (node) AccessibilityInfo.setAccessibilityFocus(node);
  }, [open]);

  if (!open) return null;

  return (
    <View style={StyleSheet.absoluteFill} accessibilityViewIsModal>
      <Pressable
        style={StyleSheet.absoluteFill}
        onPress={() => onClose()}
        accessibilityRole="button"
        accessibilityLabel="Close menu"
      />
      <View
        ref={menuRef}
        accessibilityRole="menu"
        accessibilityLabel="Add"
        style={[
          styles.menu,
          { backgroundColor: theme.surface, borderColor: theme.border },
        ]}
      >
        {items.map((item) => (
          <Pressable
            key={item}
            onPress={() => {
              onClose({ picked: true });
              onSelect(item);
            }}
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
            <ThemedText style={styles.itemText}>{ITEMS[item].label}</ThemedText>
          </Pressable>
        ))}
      </View>
    </View>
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
  // Just above the message box, over the "+".
  menu: {
    position: "absolute",
    left: Spacing.sm,
    bottom: Spacing.sm,
    minWidth: 240,
    padding: Spacing.xs,
    borderRadius: BorderRadius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    ...Shadows.medium,
  },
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
