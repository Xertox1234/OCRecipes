import { Platform } from "react-native";
import { Spacing } from "@/constants/theme";

/**
 * Top padding for the header of a `<Modal presentationStyle="pageSheet">`.
 * iOS lays the sheet out as a card below the status bar. Android ignores
 * pageSheet and opens a full, edge-to-edge window (mandatory on Android 16),
 * so the header starts under the status bar unless it adds the inset.
 */
export function pageSheetHeaderPaddingTop(
  insetTop: number,
  os: typeof Platform.OS = Platform.OS,
): number {
  return Spacing.lg + (os === "android" ? insetTop : 0);
}

/**
 * Top inset for a screen shown as a native-stack `presentation: "modal"`.
 * iOS draws it as a sheet card that already starts below the status bar, yet
 * the safe-area inset still reports the status-bar height, so adding it
 * pushes the sheet's own chrome down twice. Android shows the screen full
 * window, so there the inset is real.
 */
export function pageSheetTopInset(
  insetTop: number,
  os: typeof Platform.OS = Platform.OS,
): number {
  return os === "android" ? insetTop : 0;
}
