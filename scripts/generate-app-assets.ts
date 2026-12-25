/**
 * Draws the app icon and splash pictures from the logo (client/constants/logo.ts).
 * No network, no key: the same files every time.
 *
 * Usage:
 *   npx tsx scripts/generate-app-assets.ts
 */

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

import { LOGO_BOWL, LOGO_COLOURS, LOGO_LINES } from "../client/constants/logo";

const ASSETS_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../assets/images",
);

type Drawing = {
  colours: keyof typeof LOGO_COLOURS;
  /** Paint the set's background; without it the picture is see-through. */
  background?: boolean;
  /** Everything in white, for Android's themed icon. */
  white?: boolean;
  /** Size of the drawing in its box, around the middle. */
  scale?: number;
};

type Asset = Drawing & { file: string; size: number };

// Android's launchers cut the icon to a circle 33 from the middle of a 100 box.
const ANDROID_SCALE = 0.74;

export const ASSETS: Asset[] = [
  { file: "icon.png", size: 1024, colours: "icon", background: true },
  { file: "icon-dark.png", size: 1024, colours: "iconDark", background: true },
  {
    file: "icon-tinted.png",
    size: 1024,
    colours: "iconTinted",
    background: true,
  },
  {
    file: "android-icon-foreground.png",
    size: 1024,
    colours: "icon",
    scale: ANDROID_SCALE,
  },
  {
    file: "android-icon-monochrome.png",
    size: 432,
    colours: "icon",
    white: true,
    scale: ANDROID_SCALE,
  },
  { file: "splash-icon.png", size: 1024, colours: "icon" },
  { file: "splash-icon-dark.png", size: 1024, colours: "iconDark" },
  { file: "favicon.png", size: 48, colours: "icon", background: true },
];

export function iconSvg({
  colours,
  background = false,
  white = false,
  scale = 1,
}: Drawing): string {
  const set = LOGO_COLOURS[colours];
  const lines = white ? "#FFFFFF" : set.lines;
  const bowl = white ? "#FFFFFF" : set.bowl;
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">`,
    background && set.background
      ? `<rect width="100" height="100" fill="${set.background}"/>`
      : "",
    `<g transform="translate(50 50) scale(${scale}) translate(-50 -50)">`,
    ...LOGO_LINES.map(
      ({ x, y, width, height, radius }) =>
        `<rect x="${x}" y="${y}" width="${width}" height="${height}" rx="${radius}" fill="${lines}"/>`,
    ),
    `<path d="${LOGO_BOWL}" fill="${bowl}"/>`,
    `</g></svg>`,
  ].join("");
}

export function renderAsset(asset: Asset): Promise<Buffer> {
  const image = sharp(Buffer.from(iconSvg(asset)), {
    // The SVG is 100 wide at 72 dpi, so this draws it at its final size.
    density: (72 * asset.size) / 100,
  }).resize(asset.size, asset.size);
  // The App Store refuses an icon with an alpha channel.
  return (asset.background ? image.removeAlpha() : image).png().toBuffer();
}

async function main(): Promise<void> {
  for (const asset of ASSETS) {
    await fs.writeFile(
      path.join(ASSETS_DIR, asset.file),
      await renderAsset(asset),
    );
    console.log(`✓ ${asset.file}`);
  }
}

if (process.argv[1]?.endsWith("generate-app-assets.ts")) {
  void main();
}
