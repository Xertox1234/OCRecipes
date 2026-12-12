import {
  pageSheetHeaderPaddingTop,
  pageSheetTopInset,
} from "../page-sheet-utils";
import { Spacing } from "@/constants/theme";

describe("pageSheetHeaderPaddingTop", () => {
  it("adds the status-bar inset on Android, where the sheet window is edge-to-edge", () => {
    expect(pageSheetHeaderPaddingTop(44, "android")).toBe(Spacing.lg + 44);
  });

  it("keeps the plain padding on iOS, where the sheet sits below the status bar", () => {
    expect(pageSheetHeaderPaddingTop(44, "ios")).toBe(Spacing.lg);
  });
});

describe("pageSheetTopInset", () => {
  it("is the status-bar inset on Android, where the sheet fills the window", () => {
    expect(pageSheetTopInset(44, "android")).toBe(44);
  });

  it("is zero on iOS, where the sheet card already starts below the status bar", () => {
    expect(pageSheetTopInset(62, "ios")).toBe(0);
  });
});
