import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { colors, glass, radius } from "@iko/ui";
import "@fontsource-variable/dm-sans/index.css";
import "@fontsource/instrument-serif/latin-400-italic.css";
import "./globals.css";
import "./home.css";
import { Header } from "@/components/Header";

export const metadata: Metadata = {
  title: "Iko: plan the group trip",
  description:
    "Everyone answers privately. Iko comes back with 3 plans that fit the group, with the trade-offs spelled out.",
};

export const viewport: Viewport = {
  themeColor: colors.background,
  width: "device-width",
  initialScale: 1,
};

/** Design tokens from @iko/ui as CSS variables, so the app and site share one palette. */
const tokens = `:root{
  --bg:${colors.background};--surface:${colors.surface};
  --text:${colors.text};--text-muted:${colors.textMuted};--text-faint:${colors.textFaint};
  --coral:${colors.accent.coral};--violet:${colors.accent.violet};--gold:${colors.accent.gold};--teal:${colors.accent.teal};
  --glass-fill:${glass.regular.fill};--glass-border:${glass.regular.border};
  --glass-thick-fill:${glass.thick.fill};--glass-thick-border:${glass.thick.border};--glass-highlight:${glass.highlight};
  --r-sm:${radius.sm}px;--r-md:${radius.md}px;--r-lg:${radius.lg}px;--r-xl:${radius.xl}px;
}`;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <style dangerouslySetInnerHTML={{ __html: tokens }} />
      </head>
      <body>
        <Header />
        {children}
      </body>
    </html>
  );
}
