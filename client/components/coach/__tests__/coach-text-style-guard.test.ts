import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

import { describe, it, expect } from "vitest";

// Coach chat audit 2026-12-11 (impeccable, native). The app has no default
// font, so a raw <Text> whose style names a size or weight but no fontFamily
// renders in the system face (SF Pro / Roboto) while the bubbles beside it are
// Familjen Grotesk; a bare fontWeight on a Familjen Grotesk face also fakes the weight on
// Android. The Coach's icons are Feather like the rest of the app, white text
// uses `theme.buttonText`, and a text-size cap is the shared constrained value
// except where a box truly cannot grow.
//
// Known limits: style objects are matched as `{ … }` with no nested braces,
// so a style built across a function call or spread from a variable is not
// read — review still owns those.

const CLIENT = join(__dirname, "..", "..", "..");
const COACH = join(CLIENT, "components", "coach");
const EXTRA = [
  join(CLIENT, "components", "ChatBubble.tsx"),
  join(CLIENT, "screens", "CoachHomeScreen.tsx"),
];

function coachFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      return name === "__tests__" ? [] : coachFiles(path);
    }
    return path.endsWith(".tsx") ? [path] : [];
  });
}

const FILES = [...coachFiles(COACH), ...EXTRA];
const rel = (path: string) => relative(CLIENT, path);

// A brace-free object literal: one style entry or one inline style object.
const STYLE_OBJECT = /\{[^{}]*\}/g;

function untypedTextStyles(source: string): string[] {
  return (source.match(STYLE_OBJECT) ?? []).filter(
    (obj) =>
      /\bfont(Size|Weight)\s*:/.test(obj) &&
      !/\bfontFamily\s*:/.test(obj) &&
      !/\.\.\.\s*Typography\./.test(obj),
  );
}

// Fixed boxes that keep a tighter literal cap, like the Plan tab's week grid
// (owner decision 2026-11-22): text inside a chart's own geometry.
const LITERAL_CAP_ALLOWED: Record<string, number> = {
  // RingPiece's value sits inside a 56pt ring and shrinks to fit.
  "components/coach/blocks/LayoutPanel.tsx": 1,
  // Ring value, label and "of" line inside the ring row; sparkline edge labels.
  "components/coach/blocks/MoreCharts.tsx": 8,
  // The seven day cells' value and day letter.
  "components/coach/blocks/WeekProgress.tsx": 2,
};

describe("Coach text style guard", () => {
  it("reads every Coach file", () => {
    // Denominator: a broken path would make every check below vacuous.
    expect(FILES.length).toBeGreaterThanOrEqual(30);
  });

  it("every text style that sets a size or weight names a Familjen Grotesk face", () => {
    const offenders = FILES.flatMap((path) =>
      untypedTextStyles(readFileSync(path, "utf8")).map(
        (obj) => `${rel(path)}: ${obj.replace(/\s+/g, " ")}`,
      ),
    );
    expect(offenders).toEqual([]);
  });

  it("the matcher catches a size-only style and passes a typed one", () => {
    // Control: one input that must be flagged, one that must not.
    expect(
      untypedTextStyles(`a: { fontSize: 14, fontWeight: "600" }`),
    ).toHaveLength(1);
    expect(
      untypedTextStyles(`a: { fontSize: 14, fontFamily: FontFamily.semiBold }`),
    ).toHaveLength(0);
    expect(
      untypedTextStyles(`a: { ...Typography.caption, fontSize: 12 }`),
    ).toHaveLength(0);
  });

  it("uses Feather icons only", () => {
    const offenders = FILES.filter((path) =>
      /\bIonicons\b/.test(readFileSync(path, "utf8")),
    ).map(rel);
    expect(offenders).toEqual([]);
  });

  it("draws white text with theme.buttonText, not a literal", () => {
    const offenders = FILES.filter((path) =>
      /["']#FFF(FFF)?["']/i.test(readFileSync(path, "utf8")),
    ).map(rel);
    expect(offenders).toEqual([]);
  });

  it("caps text size with the shared constant outside fixed boxes", () => {
    const offenders = FILES.flatMap((path) => {
      const literals = (
        readFileSync(path, "utf8").match(/maxFontSizeMultiplier=\{\d/g) ?? []
      ).length;
      const allowed = LITERAL_CAP_ALLOWED[rel(path)] ?? 0;
      return literals > allowed
        ? [`${rel(path)}: ${literals} literal caps`]
        : [];
    });
    expect(offenders).toEqual([]);
  });
});
