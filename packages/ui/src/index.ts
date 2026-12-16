/**
 * Iko design tokens: "the meeting point", in the dark.
 *
 * Iko is drawn like a transit map. Every traveler is a coloured line that
 * starts at their home airport; Iko's line (ao) is where those lines merge
 * and run on to one plan. Shared by the web app and the Expo app.
 *
 * The palette is built on the Fibonacci sequence (1, 1, 2, 3, 5, 8, 13, 21 …):
 * - Base: Fibonacci Blue, #112358 (its hex digits are 1 1 2 3 5 8).
 * - Neutrals: Fibonacci Blue's hue (224°) at Fibonacci lightness steps,
 *   5 → 8 → 13 → 21 (Fibonacci Blue itself) → 34 → 55 for surfaces, and text
 *   at 89, stepping down by Fibonacci intervals (−13, −21) for quieter text.
 * - Accents: a 24-step colour wheel anchored at position 1 on Fibonacci Blue.
 *   Fibonacci positions pick the hues: position 21 is Iko's ao, position 13 the
 *   human marker (kiiro), position 34 the alert colour. Traveler lines take
 *   positions 34, 144, 13, 5, 89, 8 and 3 (wrapped round the wheel).
 * - Proportion: deep 8 : surface 5 : raised 3 : kiiro 2 : ao 1.
 * - Spacing and radii are Fibonacci numbers; type steps are 13, 21, 34, 55, 89.
 */

export const FIBONACCI = [1, 1, 2, 3, 5, 8, 13, 21, 34, 55, 89, 144, 233] as const;

/** Fibonacci Blue's hue, position 1 on Iko's 24-step wheel. */
export const BASE_HUE = 224;

/** Hue at a position on the 24-step wheel anchored at Fibonacci Blue (15° a step). */
export function wheelHue(position: number): number {
  const step = (((position - 1) % 24) + 24) % 24;
  return (BASE_HUE + step * 15) % 360;
}

export const palette = {
  /** Neutrals: hue 224 at Fibonacci lightness. */
  deep: "#050915", // L5: the page
  surface: "#090F20", // L8: cards, tickets, inputs
  raised: "#111932", // L13: things that sit on cards, hover
  fib: "#112358", // L21: Fibonacci Blue. Hairlines, Iko's blocks
  edge: "#5A6A9C", // L55-ish: control borders (3:1 on surfaces)
  ink: "#D6DDF0", // L89: text
  inkSoft: "#AFB9D4", // L76 (89 − 13): secondary text
  faint: "#9BA5BF", // L68 (89 − 21): fine print
  /** Position 21 (164°): Iko's line and primary actions. */
  ao: "#1BDAA7",
  /** Ao at L13: Iko's notes and selected options. */
  aoMist: "#0D352A",
  /** Position 13 (44°): the human marker. Notes, selection, saved things. */
  kiiro: "#FFC933",
  /** Position 34 (359°): alerts only. */
  beni: "#F25F61",
} as const;

/** Traveler line colours in join order: wheel positions 34, 144, 13, 5, 89, 8, 3. Ao (21) is reserved for Iko. */
export const lineColors = ["#F56668", "#51A6F6", "#FFC933", "#D27EF1", "#75D651", "#F471B5", "#9F84F5"] as const;
export const linePositions = [34, 144, 13, 5, 89, 8, 3] as const;

export function lineColor(index: number): string {
  return lineColors[((index % lineColors.length) + lineColors.length) % lineColors.length]!;
}

export const colors = {
  background: palette.deep,
  surface: palette.surface,
  text: palette.ink,
  textMuted: palette.inkSoft,
  textFaint: palette.faint,
  hairline: palette.fib,
  /** Text that sits on ao or kiiro fills. */
  onAccent: palette.deep,
  /** Accents each have one job, so colour always means the same thing. */
  accent: {
    booking: "#FF9B6B", // links that leave Iko to book
    ai: palette.ao, // Iko speaking
    money: palette.kiiro, // prices and balances
    done: palette.ao, // done, paid, confirmed
  },
  danger: palette.beni,
} as const;

export type AccentRole = "booking" | "ai" | "money" | "done";

export const accentFor: Record<AccentRole, string> = {
  booking: colors.accent.booking,
  ai: colors.accent.ai,
  money: colors.accent.money,
  done: colors.accent.done,
};

/** Fibonacci radii, by hierarchy: notes 3, inputs 8, cards 13, tickets 21, photos 34. */
export const radius = { note: 3, sm: 8, md: 13, ticket: 21, xl: 34, pill: 999 } as const;
/** Fibonacci spacing. */
export const space = { 1: 2, 2: 3, 3: 5, 4: 8, 5: 13, 6: 21, 7: 34, 8: 55, 9: 89, 10: 144 } as const;

export const type = {
  /** Fontshare pair: Chubbo (Iko's voice, headlines, prices) + Supreme (interface). Sharpie is the humans' marker. */
  family: { display: "Chubbo", sans: "Supreme", hand: "Sharpie" },
  /** Fibonacci steps; body stays at 16 for reading. */
  size: { caption: 13, body: 16, lead: 21, title: 34, section: 55, display: 89 },
  weight: { regular: "400", medium: "500", bold: "700" },
} as const;

/** Primary actions are ao pills with deep text and a station dot that stretches into a line. */
export const button = {
  primary: { background: palette.ao, text: palette.deep, radius: radius.pill },
  secondary: { background: palette.surface, text: palette.ink, border: palette.edge, radius: radius.pill },
} as const;

/** Tailwind / NativeWind theme extension. */
export const tailwindTheme = {
  colors: {
    bg: colors.background,
    surface: colors.surface,
    raised: palette.raised,
    fib: palette.fib,
    ink: colors.text,
    muted: colors.textMuted,
    faint: colors.textFaint,
    ao: palette.ao,
    kiiro: palette.kiiro,
    beni: palette.beni,
  },
  borderRadius: { note: `${radius.note}px`, sm: `${radius.sm}px`, md: `${radius.md}px`, ticket: `${radius.ticket}px` },
  fontFamily: {
    sans: [type.family.sans, "system-ui", "sans-serif"],
    display: [type.family.display, "Georgia", "serif"],
    hand: [type.family.hand, "cursive"],
  },
} as const;

/** WCAG contrast ratio between two #RRGGBB colours. */
export function contrastRatio(a: string, b: string): number {
  const lum = (hex: string) => {
    const [r, g, bl] = [1, 3, 5].map((i) => {
      const c = parseInt(hex.slice(i, i + 2), 16) / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    }) as [number, number, number];
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** Hue of a #RRGGBB colour in degrees. */
export function hueOf(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number];
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  if (d === 0) return 0;
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
}
