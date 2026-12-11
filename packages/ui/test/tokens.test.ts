import { describe, expect, it } from "vitest";
import { colors, contrastRatio } from "../src/index.js";

describe("design tokens", () => {
  it("keeps body text readable on the dark background (WCAG AA)", () => {
    expect(contrastRatio(colors.text, colors.background)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(colors.textMuted, colors.background)).toBeGreaterThanOrEqual(4.5);
  });

  it("keeps every accent readable as text on the background", () => {
    for (const accent of Object.values(colors.accent)) {
      expect(contrastRatio(accent, colors.background)).toBeGreaterThanOrEqual(4.5);
    }
  });
});
