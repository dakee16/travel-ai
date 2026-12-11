/**
 * Tragent design tokens, taken from the dark liquid-glass app screens.
 * No gradients: depth comes from solid shapes behind frosted glass.
 * Shared by the web trip link (Tailwind) and the Expo app (NativeWind).
 */

export const colors = {
  background: "#07090D",
  surface: "#0E1117",
  text: "#F3F5F8",
  textMuted: "#B4BDC8",
  textFaint: "#7D8794",
  hairline: "rgba(255,255,255,0.10)",
  /** Accents each have one job, so colour always means the same thing. */
  accent: {
    coral: "#FF8A6E", // bookings and travel
    violet: "#B3A5FF", // Tragent / AI
    gold: "#F4C66B", // money
    teal: "#5EDBC5", // done, paid, confirmed
  },
  danger: "#FF6B6B",
} as const;

export type AccentRole = "booking" | "ai" | "money" | "done";

export const accentFor: Record<AccentRole, string> = {
  booking: colors.accent.coral,
  ai: colors.accent.violet,
  money: colors.accent.gold,
  done: colors.accent.teal,
};

export const glass = {
  /** Chat bubbles, cards. */
  regular: { fill: "rgba(255,255,255,0.06)", border: "rgba(255,255,255,0.12)", blur: 24 },
  /** Composer, tab bar, sheets: floats above content. */
  thick: { fill: "rgba(255,255,255,0.10)", border: "rgba(255,255,255,0.18)", blur: 40 },
  /** Specular top edge that makes glass read as glass. */
  highlight: "rgba(255,255,255,0.22)",
} as const;

export const radius = { sm: 10, md: 16, lg: 22, xl: 28, pill: 999 } as const;
export const space = { 1: 4, 2: 8, 3: 12, 4: 16, 5: 20, 6: 24, 8: 32, 10: 40 } as const;

export const type = {
  family: { sans: "Inter", display: "Inter Display", mono: "JetBrains Mono" },
  size: { caption: 12, body: 15, bodyLarge: 17, title: 22, display: 30 },
  weight: { regular: "400", medium: "500", semibold: "600" },
} as const;

/** Primary actions are solid white pills with dark text. */
export const button = {
  primary: { background: colors.text, text: colors.background, radius: radius.pill },
  secondary: { background: glass.regular.fill, text: colors.text, border: glass.regular.border, radius: radius.pill },
} as const;

/** Tailwind / NativeWind theme extension. */
export const tailwindTheme = {
  colors: {
    bg: colors.background,
    surface: colors.surface,
    ink: colors.text,
    muted: colors.textMuted,
    faint: colors.textFaint,
    coral: colors.accent.coral,
    violet: colors.accent.violet,
    gold: colors.accent.gold,
    teal: colors.accent.teal,
  },
  borderRadius: { sm: `${radius.sm}px`, md: `${radius.md}px`, lg: `${radius.lg}px`, xl: `${radius.xl}px` },
  fontFamily: { sans: [type.family.sans, "system-ui", "sans-serif"] },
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
