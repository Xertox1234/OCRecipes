import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

import { MAX_CONTENT_WIDTH } from "@/constants/theme";
import {
  FULL_BLEED_ROUTES,
  carouselCardWidth,
  columnBleed,
  curatedCardWidth,
  isFullBleedRoute,
  resolveContentWidth,
  sheetSideMargin,
} from "../content-width-utils";

const CLIENT = join(__dirname, "..", "..");
const NAV = join(CLIENT, "navigation");

// The widest phone the app ships to (iPhone Pro Max class, 440pt). The cap must sit
// above it so a phone never sees a layout change.
const WIDEST_PHONE = 440;

describe("MAX_CONTENT_WIDTH", () => {
  it("sits above the widest phone, so phones are untouched", () => {
    expect(MAX_CONTENT_WIDTH).toBeGreaterThan(WIDEST_PHONE);
  });

  it("keeps body text near a 65–80 character line (Familjen Grotesk 16pt ≈ 6.4pt a character, 24pt side padding)", () => {
    const chars = (MAX_CONTENT_WIDTH - 2 * 24) / 6.4;
    expect(chars).toBeGreaterThanOrEqual(65);
    expect(chars).toBeLessThanOrEqual(80);
  });
});

describe("resolveContentWidth", () => {
  it("is the window width on a phone", () => {
    expect(resolveContentWidth(393, null)).toBe(393);
  });

  it("is the cap on a tablet before the column has measured itself", () => {
    expect(resolveContentWidth(1024, null)).toBe(MAX_CONTENT_WIDTH);
  });

  it("prefers the column's measured width (a sheet narrower than the window)", () => {
    expect(resolveContentWidth(1024, 540)).toBe(540);
  });

  it("ignores a zero measurement (not laid out yet)", () => {
    expect(resolveContentWidth(1024, 0)).toBe(MAX_CONTENT_WIDTH);
  });
});

describe("carousel card widths", () => {
  it("are the same fractions of the content width as before", () => {
    expect(carouselCardWidth(393)).toBe(Math.round(393 * 0.85));
    expect(curatedCardWidth(393)).toBe(Math.round(393 * 0.72));
  });

  it("follow the column on a tablet, not the window", () => {
    expect(carouselCardWidth(MAX_CONTENT_WIDTH)).toBe(
      Math.round(MAX_CONTENT_WIDTH * 0.85),
    );
  });
});

describe("full-bleed routes", () => {
  it("leave the nested navigators and the camera screens full width", () => {
    for (const name of [
      "Main",
      "Onboarding",
      "Scan",
      "ReceiptCapture",
      "CookSessionCapture",
      "CoachBarcodeScan",
      "BatchScan",
    ]) {
      expect(isFullBleedRoute(name), name).toBe(true);
    }
  });

  it("cap ordinary screens, including full-screen ones that show text", () => {
    for (const name of ["CoachChat", "CookMode", "NutritionDetail", "Home"]) {
      expect(isFullBleedRoute(name), name).toBe(false);
    }
  });

  it("names only routes that exist in the root stack (a rename would silently cap a camera)", () => {
    const root = readFileSync(join(NAV, "RootStackNavigator.tsx"), "utf8");
    for (const name of FULL_BLEED_ROUTES) {
      expect(root, name).toContain(`name="${name}"`);
    }
  });
});

describe("every stack navigator uses the shared width cap", () => {
  const stackFiles = readdirSync(NAV).filter(
    (f) =>
      f.endsWith("Navigator.tsx") &&
      readFileSync(join(NAV, f), "utf8").includes("<Stack.Navigator"),
  );

  it("finds all six stack navigators (denominator)", () => {
    expect(stackFiles.sort()).toEqual([
      "ChatStackNavigator.tsx",
      "HomeStackNavigator.tsx",
      "MealPlanStackNavigator.tsx",
      "OnboardingNavigator.tsx",
      "ProfileStackNavigator.tsx",
      "RootStackNavigator.tsx",
    ]);
  });

  it.each(stackFiles)("%s passes screenLayout", (file) => {
    const src = readFileSync(join(NAV, file), "utf8");
    expect(src).toMatch(/screenLayout=\{contentWidthScreenLayout\}/);
  });

  // React Navigation picks `screen.layout ?? group layout ?? screenLayout`: a
  // screen's own `layout` REPLACES the navigator's, so it must apply the cap itself.
  const layoutFns = stackFiles.flatMap((file) => {
    const src = readFileSync(join(NAV, file), "utf8");
    const names = new Set(
      [...src.matchAll(/\blayout=\{(\w+)\}/g)].map((m) => m[1]),
    );
    return [...names].map((name) => ({ file, name, src }));
  });

  it("finds the screen-level layout functions (denominator)", () => {
    expect(layoutFns.map((l) => `${l.file}:${l.name}`)).toEqual([
      "RootStackNavigator.tsx:withSheetProvider",
    ]);
  });

  it.each(layoutFns)(
    "$file: screen-level layout $name still applies the width cap",
    ({ name, src }) => {
      const body = src.match(
        new RegExp(`function ${name}\\([\\s\\S]*?\\n}\\n`),
      )?.[0];
      expect(body, `function ${name} not found`).toBeDefined();
      expect(body).toMatch(/contentWidthScreenLayout\(/);
    },
  );
});

describe("content sizes from the column, not the window", () => {
  // Only full-bleed camera code, the opening (it covers the window) and the hook that
  // does the capping may size from the window's width. Heights and fontScale are fine
  // anywhere.
  const ALLOWED = new Set([
    "components/Opening.tsx",
    "camera/shell/TipsCarousel.tsx",
    "camera/components/ScanReticle.tsx",
    "screens/CoachBarcodeScanScreen.tsx",
    "screens/ScanScreen.tsx",
    "hooks/useContentWidth.ts",
  ]);

  function walk(dir: string, out: string[] = []): string[] {
    for (const entry of readdirSync(dir)) {
      if (entry === "__tests__" || entry === "node_modules") continue;
      const full = join(dir, entry);
      if (statSync(full).isDirectory()) walk(full, out);
      else if (/\.tsx?$/.test(entry)) out.push(full);
    }
    return out;
  }

  const WINDOW_READ =
    /useWindowDimensions\(\)|Dimensions\.get\(["']window["']\)/;
  const files = walk(CLIENT);
  const readers = files
    .filter((f) =>
      readFileSync(f, "utf8")
        .split("\n")
        .some((line) => WINDOW_READ.test(line) && /\bwidth\b/.test(line)),
    )
    .map((f) => relative(CLIENT, f));

  it("scans the whole client (denominator)", () => {
    expect(files.length).toBeGreaterThan(300);
  });

  it("matcher control: every allowlisted file still reads the window width", () => {
    for (const f of ALLOWED) expect(readers, f).toContain(f);
  });

  it("no other file sizes content from the window width", () => {
    expect(readers.filter((f) => !ALLOWED.has(f))).toEqual([]);
  });
});

describe("columnBleed", () => {
  it("is 0 on a phone, where the column is the window", () => {
    expect(columnBleed(393, 393)).toBe(0);
  });

  it("is the gap each side of the centred column on a tablet", () => {
    expect(columnBleed(1024, MAX_CONTENT_WIDTH)).toBe(
      (1024 - MAX_CONTENT_WIDTH) / 2,
    );
  });

  it("never goes negative (a column measured wider than the window)", () => {
    expect(columnBleed(600, 700)).toBe(0);
  });
});

describe("sheetSideMargin", () => {
  it("is 0 on a phone", () => {
    expect(sheetSideMargin(393)).toBe(0);
    expect(sheetSideMargin(MAX_CONTENT_WIDTH)).toBe(0);
  });

  it("centres a MAX_CONTENT_WIDTH sheet on a tablet", () => {
    expect(sheetSideMargin(1024)).toBe((1024 - MAX_CONTENT_WIDTH) / 2);
    expect(1024 - 2 * sheetSideMargin(1024)).toBe(MAX_CONTENT_WIDTH);
  });
});

describe("every BottomSheetModal mount gets the tablet width style", () => {
  function walk(dir: string, out: string[] = []): string[] {
    for (const entry of readdirSync(dir)) {
      if (entry === "__tests__" || entry === "node_modules") continue;
      const full = join(dir, entry);
      if (statSync(full).isDirectory()) walk(full, out);
      else if (/\.tsx$/.test(entry)) out.push(full);
    }
    return out;
  }

  const mounts = walk(CLIENT)
    // Line-start only: a JSDoc or comment that names the component is not a mount.
    .filter((f) => /^\s*<BottomSheetModal\b/m.test(readFileSync(f, "utf8")))
    .map((f) => relative(CLIENT, f));

  it("finds the mount files (denominator)", () => {
    expect(mounts.length).toBeGreaterThanOrEqual(11);
  });

  // A sheet is portalled outside the screen column, so it takes its width from
  // useSheetWidthStyle(), directly or through useSheetHostProps().
  it.each(mounts)("%s", (file) => {
    const src = readFileSync(join(CLIENT, file), "utf8");
    expect(src).toMatch(/useSheetWidthStyle\(|useSheetHostProps\(/);
  });
});
