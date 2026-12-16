import { describe, expect, it } from "vitest";
import {
  BASE_HUE,
  FIBONACCI,
  colors,
  contrastRatio,
  hueOf,
  lineColor,
  lineColors,
  linePositions,
  palette,
  radius,
  space,
  wheelHue,
} from "../src/index.js";

const near = (a: number, b: number, within = 4) => Math.min(Math.abs(a - b), 360 - Math.abs(a - b)) <= within;

describe("design tokens", () => {
  it("keeps text readable on every dark surface (WCAG AA)", () => {
    for (const bg of [palette.deep, palette.surface, palette.raised, palette.fib]) {
      expect(contrastRatio(colors.text, bg)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(colors.textMuted, bg)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(colors.textFaint, bg)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("keeps every accent readable as text on the page", () => {
    for (const accent of Object.values(colors.accent)) {
      expect(contrastRatio(accent, colors.background)).toBeGreaterThanOrEqual(4.5);
    }
    expect(contrastRatio(colors.danger, palette.surface)).toBeGreaterThanOrEqual(4.5);
  });

  it("keeps dark text readable on ao and kiiro fills, and control borders visible", () => {
    expect(contrastRatio(colors.onAccent, palette.ao)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(colors.onAccent, palette.kiiro)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(palette.edge, palette.surface)).toBeGreaterThanOrEqual(3);
  });

  it("builds the palette on Fibonacci Blue and Fibonacci wheel positions", () => {
    expect(palette.fib).toBe("#112358");
    expect(near(hueOf(palette.fib), BASE_HUE)).toBe(true);
    expect(near(hueOf(palette.ao), wheelHue(21))).toBe(true);
    expect(near(hueOf(palette.kiiro), wheelHue(13))).toBe(true);
    expect(near(hueOf(palette.beni), wheelHue(34))).toBe(true);
    lineColors.forEach((c, i) => {
      expect(FIBONACCI).toContain(linePositions[i]);
      expect(near(hueOf(c), wheelHue(linePositions[i]!))).toBe(true);
    });
  });

  it("uses Fibonacci numbers for spacing and radii", () => {
    for (const v of Object.values(space)) expect(FIBONACCI).toContain(v);
    for (const [k, v] of Object.entries(radius)) if (k !== "pill") expect(FIBONACCI).toContain(v);
  });

  it("never gives a traveler Iko's own line colour", () => {
    expect(lineColors).not.toContain(palette.ao);
    expect(lineColor(0)).toBe(lineColors[0]);
    expect(lineColor(lineColors.length)).toBe(lineColors[0]);
  });
});
