import { join } from "node:path";
import { describe, expect, it } from "vitest";
import sharp from "sharp";

import {
  LOGO_BOWL,
  LOGO_COLOURS,
  LOGO_LINES,
} from "../../client/constants/logo";
import appJson from "../../app.json";
import { ASSETS, iconSvg, renderAsset } from "../generate-app-assets";

const asset = (file: string) => {
  const found = ASSETS.find((a) => a.file === file);
  if (!found) throw new Error(`no asset ${file}`);
  return found;
};

/** How far the furthest painted pixel is from the middle, in a 100 box. */
async function reach(file: string): Promise<number> {
  const { data, info } = await sharp(await renderAsset(asset(file)))
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  let far = 0;
  for (let y = 0; y < info.height; y++) {
    for (let x = 0; x < info.width; x++) {
      if (data[(y * info.width + x) * 4 + 3] < 8) continue;
      far = Math.max(
        far,
        Math.hypot(x + 0.5 - info.width / 2, y + 0.5 - info.height / 2),
      );
    }
  }
  return (far / info.width) * 100;
}

describe("iconSvg", () => {
  it.each(["icon", "iconDark", "iconTinted"] as const)(
    "%s holds its background, both lines and the bowl",
    (colours) => {
      const svg = iconSvg({ colours, background: true });
      const { background, bowl, lines } = LOGO_COLOURS[colours];
      expect(svg).toContain(
        `<rect width="100" height="100" fill="${background}"/>`,
      );
      expect(svg.split(`fill="${lines}"`)).toHaveLength(LOGO_LINES.length + 1);
      expect(svg).toContain(`<path d="${LOGO_BOWL}" fill="${bowl}"/>`);
    },
  );
});

describe("the asset files", () => {
  it("fills the iOS icons to the corners, with nothing see-through", async () => {
    for (const file of ["icon.png", "icon-dark.png", "icon-tinted.png"]) {
      const image = sharp(await renderAsset(asset(file)));
      const { width, height, hasAlpha } = await image.metadata();
      expect([file, width, height, hasAlpha]).toEqual([
        file,
        1024,
        1024,
        false,
      ]);
    }
  });

  it("keeps Android's icon inside the circle every launcher shows", async () => {
    for (const file of [
      "android-icon-foreground.png",
      "android-icon-monochrome.png",
    ]) {
      const far = await reach(file);
      expect(far).toBeGreaterThan(25);
      expect(far).toBeLessThan(33);
    }
  });

  it("keeps the splash picture inside the circle Android cuts out of it", async () => {
    const splash = appJson.expo.plugins.find(
      (p) => Array.isArray(p) && p[0] === "expo-splash-screen",
    )?.[1] as { imageWidth: number };
    for (const file of ["splash-icon.png", "splash-icon-dark.png"]) {
      const far = ((await reach(file)) / 100) * splash.imageWidth;
      expect(far).toBeGreaterThan(75);
      expect(far).toBeLessThan(96);
    }
  });

  /** Each colour that fills more than 3% of the picture; an edge's never does. */
  const flatColours = (pixels: Buffer) => {
    const counts = new Map<string, number>();
    for (let i = 0; i < pixels.length; i += 4) {
      const colour = pixels.toString("hex", i, i + 4);
      counts.set(colour, (counts.get(colour) ?? 0) + 1);
    }
    return [...counts]
      .filter(([, count]) => count > (pixels.length / 4) * 0.03)
      .map(([colour]) => colour)
      .sort();
  };

  // After changing the logo or its colours: npx tsx scripts/generate-app-assets.ts
  it.each(ASSETS)("$file is what the script draws today", async (a) => {
    const pixels = (image: string | Buffer) =>
      sharp(image).ensureAlpha().raw().toBuffer();
    const saved = await pixels(join(__dirname, "../../assets/images", a.file));
    const drawn = await pixels(await renderAsset(a));
    expect(saved).toHaveLength(drawn.length);
    // Edges may be smoothed a little differently on another computer.
    let different = 0;
    for (let i = 0; i < drawn.length; i++) {
      if (Math.abs(saved[i] - drawn[i]) > 40) different++;
    }
    expect(different / drawn.length).toBeLessThan(0.0005);
    // That lets a small change of colour through, so the flat colours must match.
    expect(flatColours(saved)).toEqual(flatColours(drawn));
  });

  it("gives the same bytes every time", async () => {
    for (const a of ASSETS) {
      expect((await renderAsset(a)).equals(await renderAsset(a))).toBe(true);
    }
  });
});

describe("app.json", () => {
  const { ios, android, plugins } = appJson.expo;

  it("points iOS at the light, dark and tinted icons", () => {
    expect((ios as { icon?: unknown }).icon).toEqual({
      light: "./assets/images/icon.png",
      dark: "./assets/images/icon-dark.png",
      tinted: "./assets/images/icon-tinted.png",
    });
  });

  it("puts the logo's own colours behind Android's icon and the splash", () => {
    expect(android.adaptiveIcon.backgroundColor).toBe(
      LOGO_COLOURS.icon.background,
    );
    expect(plugins).toContainEqual([
      "expo-splash-screen",
      {
        image: "./assets/images/splash-icon.png",
        imageWidth: 200,
        resizeMode: "contain",
        backgroundColor: LOGO_COLOURS.icon.background,
        dark: {
          image: "./assets/images/splash-icon-dark.png",
          backgroundColor: LOGO_COLOURS.iconDark.background,
        },
      },
    ]);
  });
});
