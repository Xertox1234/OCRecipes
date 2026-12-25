interface ThemeColors {
  errorSolid: string;
  buttonText: string;
  backgroundRoot: string;
  backgroundSecondary: string;
  text: string;
}

interface ConfirmButtonStyle {
  backgroundColor: string;
  textColor: string;
}

/**
 * Returns button style for the confirm action based on destructive flag.
 * Destructive: red (theme.errorSolid) background, white text — `error` is a
 * text colour and fails AA under white in dark mode.
 * Non-destructive: the main button, `text` with `backgroundRoot` words.
 */
export function getConfirmButtonStyle(
  destructive: boolean,
  theme: ThemeColors,
): ConfirmButtonStyle {
  return destructive
    ? { backgroundColor: theme.errorSolid, textColor: theme.buttonText }
    : { backgroundColor: theme.text, textColor: theme.backgroundRoot };
}

/**
 * Returns cancel button style — always secondary variant.
 */
export function getCancelButtonStyle(theme: ThemeColors): ConfirmButtonStyle {
  return {
    backgroundColor: theme.backgroundSecondary,
    textColor: theme.text,
  };
}

/**
 * Returns default button labels based on destructive flag.
 */
export function getDefaultLabels(destructive: boolean): {
  confirmLabel: string;
  cancelLabel: string;
} {
  return {
    confirmLabel: destructive ? "Delete" : "Confirm",
    cancelLabel: "Cancel",
  };
}
