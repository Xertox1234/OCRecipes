import { BaseColors } from "./base-colors";

/** The seven colours a user can pick, in the order they are offered. */
export const ACCENT_IDS = [
  "orange",
  "lemon",
  "pistachio",
  "blueberry",
  "aubergine",
  "herb",
  "black",
] as const;

export type AccentId = (typeof ACCENT_IDS)[number];

export const DEFAULT_ACCENT: AccentId = "orange";

export const ACCENT_NAMES: Record<AccentId, string> = {
  orange: "Original orange",
  lemon: "Lemon and black",
  pistachio: "Pistachio and forest",
  blueberry: "Blueberry",
  aubergine: "Aubergine and lilac",
  herb: "Herb green",
  black: "All black",
};

export function isAccentId(value: unknown): value is AccentId {
  return ACCENT_IDS.some((id) => id === value);
}

/**
 * Opacity of a `withOpacity(theme.link, …)` tint that carries `theme.link`
 * TEXT (a chip or button label). The tint darkens toward `link`, so the label
 * loses contrast as the opacity rises: at 0.04 every accent set keeps 4.5:1. A
 * tint behind only an icon may be stronger (icons need 3:1). A chip that can
 * sit on any surface takes the opaque `linkTintSolid` instead.
 */
export const LINK_TEXT_TINT_OPACITY = 0.04;

type Scheme = "light" | "dark";

interface AccentSet {
  /** Mic, send, selected chips: a fill with something on it. */
  fill: string;
  /** What sits on `fill`. */
  onFill: string;
  /** Links and accent-coloured words. */
  words: string;
  /** Marks with no words on them, when they differ from `words`. */
  control?: string;
  /** The soft patch behind a highlighted block. */
  wash: string;
}

const ACCENT_SETS: Record<AccentId, Record<Scheme, AccentSet>> = {
  orange: {
    light: {
      fill: "#B5451C",
      onFill: "#FFFFFF",
      words: "#B5451C",
      wash: "#FBEAE3",
    },
    dark: {
      fill: "#E07050",
      onFill: "#1F0D06",
      words: "#E07050",
      wash: "#341A11",
    },
  },
  lemon: {
    light: {
      fill: "#FFD21F",
      onFill: "#101113",
      words: "#101113",
      wash: "#FFF3B8",
    },
    dark: {
      fill: "#FFD21F",
      onFill: "#101113",
      words: "#F4F4F5",
      control: "#FFD21F",
      wash: "#3B330C",
    },
  },
  pistachio: {
    light: {
      fill: "#C3E58A",
      onFill: "#17361F",
      words: "#1D5A31",
      wash: "#EBF6D8",
    },
    dark: {
      fill: "#C3E58A",
      onFill: "#17361F",
      words: "#C3E58A",
      wash: "#22321A",
    },
  },
  blueberry: {
    light: {
      fill: "#3A3FC4",
      onFill: "#FFFFFF",
      words: "#3A3FC4",
      wash: "#E9EAFB",
    },
    dark: {
      fill: "#A9ADFF",
      onFill: "#12143F",
      words: "#A9ADFF",
      wash: "#1E2047",
    },
  },
  aubergine: {
    light: {
      fill: "#D9B8F5",
      onFill: "#35104A",
      words: "#6A2A8C",
      wash: "#F4EAFC",
    },
    dark: {
      fill: "#D9B8F5",
      onFill: "#35104A",
      words: "#D9B8F5",
      wash: "#32203F",
    },
  },
  herb: {
    light: {
      fill: "#0B6B45",
      onFill: "#FFFFFF",
      words: "#0B6B45",
      wash: "#E2F2EA",
    },
    dark: {
      fill: "#5FD3A0",
      onFill: "#04291A",
      words: "#5FD3A0",
      wash: "#0F2D20",
    },
  },
  black: {
    light: {
      fill: "#101113",
      onFill: "#FFFFFF",
      words: "#101113",
      wash: "#ECECEF",
    },
    dark: {
      fill: "#F4F4F5",
      onFill: "#101113",
      words: "#F4F4F5",
      wash: "#2A2B30",
    },
  },
};

/** `amount` (0 to 1) of `over` laid on `base`, as an opaque hex. */
function mix(over: string, amount: number, base: string): string {
  const channel = (hex: string, i: number) =>
    parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16);
  return `#${[0, 1, 2]
    .map((i) =>
      Math.round(amount * channel(over, i) + (1 - amount) * channel(base, i))
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
}

function buildTheme(scheme: Scheme, accent: AccentId) {
  const base = BaseColors[scheme];
  const set = ACCENT_SETS[accent][scheme];
  const link = set.words;
  const control = set.control ?? link;
  const linkLooksLikeText = link === base.text;
  return {
    ...base,
    /** Accent-coloured TEXT and icons. As a fill use `accentSolid`. */
    link,
    /** `link` moved a quarter of the way to the text, or away from it when they match. */
    linkPressed: mix(
      linkLooksLikeText ? base.backgroundRoot : base.text,
      0.25,
      link,
    ),
    linkOnSecondary: link,
    tabIconSelected: link,
    /**
     * Opaque fill behind `link` TEXT on a chip or badge that can sit on any
     * surface: `link` at LINK_TEXT_TINT_OPACITY over the page, baked in.
     */
    linkTintSolid: mix(link, LINK_TEXT_TINT_OPACITY, base.backgroundRoot),
    /** Text-field focus: a 1.5px ring and a light fill over the resting one. */
    focusRing: control,
    focusFill: `${link}0f`,
    /**
     * Accent FILL with something on it: mic, send, selected chips, badges.
     * Whatever sits on it is `onAccent`, never white. A light accent
     * (lemon, pistachio, lilac) nearly vanishes on white, so a bar or dot
     * with nothing on it uses `control`.
     */
    accentSolid: set.fill,
    onAccent: set.onFill,
    /** Soft patch behind a highlighted block. `text` and `link` read on it. */
    accentWash: set.wash,
    /** Marks with no words on them: bars, rings, dots, slider fills, switches. */
    control,
    /** The knob or tick drawn on `control`. */
    onControl: base.backgroundRoot,
    /** Links are plain text colour in this set, so they need an underline or an outline. */
    linkLooksLikeText,
  };
}

export type AppTheme = ReturnType<typeof buildTheme>;

function buildSchemes(accent: AccentId): Record<Scheme, AppTheme> {
  return {
    light: buildTheme("light", accent),
    dark: buildTheme("dark", accent),
  };
}

// Built once, so a theme is the same object on every render.
const THEMES: Record<AccentId, Record<Scheme, AppTheme>> = {
  orange: buildSchemes("orange"),
  lemon: buildSchemes("lemon"),
  pistachio: buildSchemes("pistachio"),
  blueberry: buildSchemes("blueberry"),
  aubergine: buildSchemes("aubergine"),
  herb: buildSchemes("herb"),
  black: buildSchemes("black"),
};

export function themeFor(scheme: Scheme, accent: AccentId): AppTheme {
  return THEMES[accent][scheme];
}
