import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { colors, lineColors, palette, radius } from "@iko/ui";
import "./globals.css";
import "./home.css";
import "./motion.css";
import { Header } from "@/components/Header";
import { Motion } from "@/components/Motion";
import { MOTION_BOOT } from "@/lib/motion-boot";

export const metadata: Metadata = {
  title: "Iko: the one in the group who actually plans the trip",
  description:
    "Iko is an AI travel assistant for group trips. Everyone answers privately, and Iko comes back with three plans the whole group can afford.",
};

export const viewport: Viewport = {
  themeColor: colors.background,
  width: "device-width",
  initialScale: 1,
};

/** Design tokens from @iko/ui as CSS variables, so the app and site share one palette. */
const tokens = `:root{
  --bg:${palette.deep};--surface:${palette.surface};--raised:${palette.raised};--fib:${palette.fib};--edge:${palette.edge};
  --ink:${palette.ink};--ink-soft:${palette.inkSoft};--faint:${palette.faint};--on-accent:${colors.onAccent};
  --ao:${palette.ao};--ao-mist:${palette.aoMist};--kiiro:${palette.kiiro};--beni:${palette.beni};--rule:${palette.fib};
  --money:${colors.accent.money};--booking:${colors.accent.booking};
  ${lineColors.map((c, i) => `--line-${i}:${c};`).join("")}
  --r-note:${radius.note}px;--r-sm:${radius.sm}px;--r-md:${radius.md}px;--r-ticket:${radius.ticket}px;--r-xl:${radius.xl}px;
}`;

/** Fontshare serves one family per stylesheet reliably, so each gets its own link. */
const FONTS = ["chubbo@400,500,700", "supreme@400,500,700", "sharpie@1"].map(
  (f) => `https://api.fontshare.com/v2/css?f%5B%5D=${f}&display=swap`,
);

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <link rel="preconnect" href="https://api.fontshare.com" />
        <link rel="preconnect" href="https://cdn.fontshare.com" crossOrigin="anonymous" />
        {FONTS.map((href) => (
          // eslint-disable-next-line @next/next/no-page-custom-font
          <link key={href} rel="stylesheet" href={href} />
        ))}
        <style dangerouslySetInnerHTML={{ __html: tokens }} />
        <script dangerouslySetInnerHTML={{ __html: MOTION_BOOT }} />
      </head>
      <body>
        <Motion />
        <Header />
        {children}
      </body>
    </html>
  );
}
