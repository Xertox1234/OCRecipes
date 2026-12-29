import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it, expect } from "vitest";
import { coachCardSurface, coachCardButton } from "../coach-card-style";
import { ACCENT_IDS, themeFor } from "@/constants/accents";
import { BorderRadius } from "@/constants/theme";
import {
  compositeOver,
  contrastRatio,
} from "../../../../../test/utils/wcag-contrast";

const THEMES = (["light", "dark"] as const).flatMap((scheme) =>
  ACCENT_IDS.map((accent) => [scheme, accent] as const),
);

// One look for every Coach card: the outline of the recipe card, over the
// page (Line, stage 4).
describe("coachCardSurface", () => {
  it.each(THEMES)(
    "%s %s: an outline, one corner, no fill",
    (scheme, accent) => {
      const theme = themeFor(scheme, accent);
      expect(coachCardSurface(theme)).toEqual({
        borderWidth: 1,
        borderRadius: 16,
        borderColor: theme.border,
      });
    },
  );

  it.each(THEMES)("%s %s: its text reads on the page", (scheme, accent) => {
    const theme = themeFor(scheme, accent);
    for (const role of [
      "text",
      "textSecondary",
      "link",
      "success",
      "error",
    ] as const) {
      expect(
        contrastRatio(theme[role], theme.backgroundRoot),
        role,
      ).toBeGreaterThanOrEqual(4.5);
    }
  });

  it.each(THEMES)("%s %s: a warning reads on its tint", (scheme, accent) => {
    const theme = themeFor(scheme, accent);
    const tint = compositeOver(theme.error, 0.12, theme.backgroundRoot);
    expect(contrastRatio(theme.badgeErrorText, tint)).toBeGreaterThanOrEqual(
      4.5,
    );
  });
});

describe("the cards in the chat", () => {
  const root = join(__dirname, "../../..");
  const files = ["coach/blocks", "recipe-finder", "recipe-chat"].flatMap(
    (dir) =>
      readdirSync(join(root, dir), { recursive: true })
        .map((file) => join(dir, String(file)))
        .filter((file) => file.endsWith(".tsx") && !file.includes("__tests__")),
  );

  it("finds them", () => {
    expect(files.length).toBeGreaterThan(30);
  });

  it("have no fill of their own at rest", () => {
    const filled = files.flatMap((file) =>
      readFileSync(join(root, file), "utf8")
        .split("\n")
        .filter(
          (line) =>
            /theme\.background(Secondary|Default)\b/.test(line) &&
            // A row under a finger.
            !/\bpressed &&/.test(line),
        )
        .map((line) => `${file}: ${line.trim()}`),
    );
    expect(filled).toEqual([]);
  });
});

describe("coachCardButton", () => {
  it("is a 44pt-minimum box with the app's button corner", () => {
    expect(coachCardButton.box.minHeight).toBe(44);
    expect(coachCardButton.box.borderRadius).toBe(BorderRadius.button);
    expect("height" in coachCardButton.box).toBe(false);
  });

  it("names its font family beside the weight", () => {
    expect(coachCardButton.text.fontFamily).toBeTruthy();
    expect(coachCardButton.text.fontSize).toBe(14);
  });
});
