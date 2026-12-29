import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

import { describe, it, expect } from "vitest";

// A light accent (lemon, pistachio, lilac) can't carry white words, so what
// sits on a fill depends on the fill:
//   main button   `text` fill,        `backgroundRoot` words
//   accent fill   `accentSolid`,      `onAccent` words
//   status fill   `successSolid` / `errorSolid`, `buttonText` words (white)
// These read source text, so they can't tell apart two fills in one file:
// where a file has a status fill and an accent fill, review owns it.

const CLIENT = join(__dirname, "..", "..");

/** Files that use white (`theme.buttonText`) with no status fill of their own. */
const WHITE_TOKEN_ALLOWED = new Set([
  "components/SwipeAction.tsx", // the caller passes the fill
  "components/SwipeableRow.tsx", // as `SwipeAction`
  "components/profile/ProfileCard.tsx", // spinner over the photo's scrim
  "components/save-button-utils.ts", // names the token for a success fill
  "components/coach/blocks/WeekPlan.tsx", // over a food photo's scrim
  "components/meal-plan/WeekGridCell.tsx", // over a food photo's scrim
  "screens/FeaturedRecipeDetailScreen.tsx", // sheet handle over the photo
  "screens/meal-plan/RecipeEntryHubScreen.tsx", // on the fixed per-card hues
]);

/** Files that write white as a fixed colour. */
const FIXED_WHITE_ALLOWED = new Set([
  "camera/components/BarcodeViewfinder.tsx", // over the live camera
  "camera/components/ProductChip.tsx", // over the live camera
  "camera/components/ScanFlashOverlay.tsx", // the shutter flash
  "camera/components/ScanReticle-utils.ts", // over the live camera
  "camera/components/ZoomLabel.tsx", // over the live camera
  "camera/shell/ScanControls.tsx", // over the live camera
  "components/GoogleSignInButton.tsx", // Google's own branding
  "components/cookbook/cookbook-cover-utils.ts", // a cover keeps its own colours
  "components/home/CarouselRecipeCard.tsx", // over a photo's scrim
  "components/toast-utils.ts", // on the status fills
  "screens/CookSessionReviewScreen.tsx", // on `successSolid`
  "screens/MenuScanResultScreen.tsx", // on `successSolid`
  "screens/ScanScreen.tsx", // confetti palette
]);

/** Files that read a theme directly instead of through a hook. */
const DIRECT_THEME_ALLOWED = new Set([
  "App.tsx", // the page behind the opening, above `ThemeProvider`
  "camera/shell/ExampleCard.tsx", // ink on the fixed white button
  "camera/shell/example-art.tsx", // a drawing with its own colours
  "components/ScanFlagBadge.tsx", // a fixed scheme over the camera; no accent colours
  "components/allergen-badge-utils.ts", // dark ink on the amber fill
]);

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (name === "__tests__" || name === "node_modules") return [];
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(name) ? [path] : [];
  });
}

const files = sourceFiles(CLIENT)
  .map((path) => ({
    rel: relative(CLIENT, path),
    // Comments name tokens they don't use.
    code: readFileSync(path, "utf8").replace(
      /\/\*[\s\S]*?\*\/|(?<!:)\/\/.*$/gm,
      "",
    ),
  }))
  .filter(({ rel }) => !rel.startsWith("constants/"));

const using = (pattern: RegExp) =>
  files.filter(({ code }) => pattern.test(code));

/** Every allowed file must still need its place on the list. */
function check(offenders: { rel: string }[], allowed: Set<string>) {
  const found = offenders.map(({ rel }) => rel);
  expect(found.filter((rel) => !allowed.has(rel))).toEqual([]);
  expect([...allowed].filter((rel) => !found.includes(rel))).toEqual([]);
}

/** The opening tag of every `<Button>` in a file. */
function buttonTags(code: string): string[] {
  return [...code.matchAll(/<Button\b/g)].map(({ index }) => {
    let depth = 0;
    let end = index;
    for (; end < code.length; end++) {
      const c = code[end];
      if (c === "{") depth++;
      else if (c === "}") depth--;
      else if (c === ">" && depth === 0) break;
    }
    return code.slice(index, end + 1);
  });
}

/** Whether a tag sets a fill, inline or through the file's own `styles`. */
function setsFill(tag: string, code: string): boolean {
  return (
    tag.includes("backgroundColor") ||
    [...tag.matchAll(/\bstyles\.(\w+)/g)].some(([, name]) =>
      new RegExp(`\\b${name}:\\s*\\{[^}]*backgroundColor`).test(code),
    )
  );
}

describe("fill roles", () => {
  it("reads the client source", () => {
    expect(files.length).toBeGreaterThan(300);
  });

  it("puts white only on status fills and photos", () => {
    check(
      using(/\btheme\.buttonText\b|"buttonText"/).filter(
        ({ code }) => !/\b(?:successSolid|errorSolid)\b/.test(code),
      ),
      WHITE_TOKEN_ALLOWED,
    );
  });

  it("writes no fixed white outside the listed files", () => {
    check(using(/["']#(?:fff|ffffff)["']/i), FIXED_WHITE_ALLOWED);
  });

  it("reads no theme directly outside the listed files", () => {
    check(using(/\bColors\s*(?:\[|\.(?:light|dark)\b)/), DIRECT_THEME_ALLOWED);
  });

  // `Button` picks its fill and its words as a pair. A caller that replaces
  // only the fill can end up with near-black words on near-black.
  it("lets no Button replace its own fill", () => {
    const tags = files.flatMap(({ rel, code }) =>
      buttonTags(code).map((tag) => ({ rel, fill: setsFill(tag, code) })),
    );
    expect(tags.length).toBeGreaterThan(100);
    expect(tags.filter(({ fill }) => fill).map(({ rel }) => rel)).toEqual([]);
  });

  it("sees a fill set inline or in the file's styles", () => {
    const code = `<Button onPress={() => go()} style={[styles.a, { backgroundColor: x }]}>
      <Button style={styles.b}> <Button style={styles.a}>
      const styles = { a: { flex: 1 }, b: { flex: 1, backgroundColor: x } }`;
    expect(buttonTags(code).map((tag) => setsFill(tag, code))).toEqual([
      true,
      true,
      false,
    ]);
  });
});
