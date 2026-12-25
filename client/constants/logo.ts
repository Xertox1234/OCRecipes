// The logo's drawing, in a 100 by 100 box: two lines of writing above a bowl.
// Imports nothing, so a script that draws the app icon can use it too.

/** The two lines of writing, top one first. */
export const LOGO_LINES: {
  x: number;
  y: number;
  width: number;
  height: number;
  radius: number;
}[] = [
  { x: 22, y: 18, width: 56, height: 10.5, radius: 5.25 },
  { x: 22, y: 35, width: 36, height: 10.5, radius: 5.25 },
];

export const LOGO_BOWL =
  "M16 52.5H84C86.2 52.5 88 54.3 87.8 56.5C86 74 70 86 50 86S14 74 12.2 56.5C12 54.3 13.8 52.5 16 52.5Z";

/** Its own colours, never the chosen accent's. The icon ones are for the app icon. */
export const LOGO_COLOURS: Record<
  "icon" | "iconDark" | "iconTinted" | "light" | "dark",
  { background: string | null; bowl: string; lines: string }
> = {
  icon: { background: "#B5451C", bowl: "#FFFFFF", lines: "#FFB997" },
  iconDark: { background: "#141312", bowl: "#FF7A45", lines: "#8F4A2F" },
  iconTinted: { background: "#1C1C1E", bowl: "#FFFFFF", lines: "#8E8E93" },
  light: { background: null, bowl: "#B5451C", lines: "#E39A78" },
  dark: { background: null, bowl: "#FF7A45", lines: "#8F4A2F" },
};
