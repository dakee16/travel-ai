/**
 * Iko design tokens: "the meeting point".
 *
 * Iko is drawn like a transit map. Every traveler is a coloured line that
 * starts at their home airport; Iko's line (ao) is where those lines merge
 * and run on to one plan. Shared by the web app and the Expo app.
 *
 * Colour names are Japanese, after the brand: 行こう, "let's go".
 * - ao 青: in Japan the "go" light is called ao (blue) and is a blue-green.
 * - ai 藍: Japanese indigo dye. Iko's "AI" is ink, not sparkles.
 * - sora 空: the sky. The pale paper everything sits on.
 * - kiiro 黄色: marker yellow. Anything a person wrote or owns.
 */

export const palette = {
  /** Ink: text, dark sections, the map's stations. */
  ai: "#1F2A68",
  aiSoft: "#4A5486",
  /** Iko's line, primary actions. Fill only: use aoDeep for text. */
  ao: "#00B39F",
  aoDeep: "#00796B",
  aoMist: "#C9EDE6",
  /** Page base, a cool sky-paper. */
  sora: "#EDF3F1",
  paper: "#FFFFFF",
  /** The human marker: sticky notes, "you", highlights. */
  kiiro: "#FFD23F",
  /** Alerts. */
  beni: "#C8283E",
  /** Hairlines on sora. */
  rule: "#CBD8D4",
} as const;

/** Each traveler gets a line colour, assigned in join order. Ao is reserved for Iko. */
export const lineColors = ["#FF7457", "#4C7DFF", "#F5A400", "#A66CF0", "#3DB85A", "#FF5FA2", "#8A5A3C"] as const;

export function lineColor(index: number): string {
  return lineColors[((index % lineColors.length) + lineColors.length) % lineColors.length]!;
}

export const colors = {
  background: palette.sora,
  surface: palette.paper,
  text: palette.ai,
  textMuted: palette.aiSoft,
  textFaint: "#5C6590",
  hairline: palette.rule,
  /** Accents each have one job, so colour always means the same thing. */
  accent: {
    booking: "#C2410C", // bookings and travel links
    ai: palette.aoDeep, // Iko speaking
    money: "#7A4E00", // prices and balances
    done: palette.aoDeep, // done, paid, confirmed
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

/** Hierarchy, not one radius for everything: tickets are notched, notes are near-square, buttons are pills. */
export const radius = { note: 4, sm: 10, md: 14, ticket: 20, xl: 28, pill: 999 } as const;
export const space = { 1: 4, 2: 8, 3: 12, 4: 16, 5: 20, 6: 24, 8: 32, 10: 40 } as const;

export const type = {
  /** Fontshare pair: Chubbo (Iko's voice, headlines, prices) + Supreme (interface). Sharpie is the humans' marker. */
  family: { display: "Chubbo", sans: "Supreme", hand: "Sharpie" },
  size: { caption: 13, body: 16, bodyLarge: 18, title: 28, display: 64 },
  weight: { regular: "400", medium: "500", bold: "700" },
} as const;

/** Primary actions are ao pills with ink text and a station dot that stretches into a line. */
export const button = {
  primary: { background: palette.ao, text: palette.ai, radius: radius.pill },
  secondary: { background: palette.paper, text: palette.ai, border: palette.ai, radius: radius.pill },
} as const;

/** Tailwind / NativeWind theme extension. */
export const tailwindTheme = {
  colors: {
    bg: colors.background,
    surface: colors.surface,
    ink: colors.text,
    muted: colors.textMuted,
    faint: colors.textFaint,
    ao: palette.ao,
    "ao-deep": palette.aoDeep,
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
