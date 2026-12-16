import { describe, expect, it } from "vitest";
import { colors, contrastRatio, lineColor, lineColors, palette } from "../src/index.js";

describe("design tokens", () => {
  it("keeps body text readable on the page and on cards (WCAG AA)", () => {
    for (const bg of [colors.background, colors.surface]) {
      expect(contrastRatio(colors.text, bg)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(colors.textMuted, bg)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(colors.textFaint, bg)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("keeps every accent readable as text on the page", () => {
    for (const accent of Object.values(colors.accent)) {
      expect(contrastRatio(accent, colors.background)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("keeps ink readable on Iko's ao buttons and the marker yellow", () => {
    expect(contrastRatio(palette.ai, palette.ao)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(palette.ai, palette.kiiro)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(palette.sora, palette.ai)).toBeGreaterThanOrEqual(4.5);
  });

  it("never gives a traveler Iko's own line colour", () => {
    expect(lineColors).not.toContain(palette.ao);
    expect(lineColor(0)).toBe(lineColors[0]);
    expect(lineColor(lineColors.length)).toBe(lineColors[0]);
  });
});
