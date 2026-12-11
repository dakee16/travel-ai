import { describe, expect, it } from "vitest";
import { DESTINATIONS, HOME_AIRPORTS } from "../lib/destinations";
import { addDays, ago, dollars, initials } from "../lib/format";

describe("formatting", () => {
  it("shows whole dollars from cents", () => {
    expect(dollars(120000)).toBe("$1,200");
    expect(dollars(64333)).toBe("$643");
  });

  it("makes initials for avatars", () => {
    expect(initials("Maya")).toBe("M");
    expect(initials("Priya Shah")).toBe("PS");
    expect(initials("  ")).toBe("?");
  });

  it("says how long ago prices were checked", () => {
    const now = Date.parse("2026-12-10T12:00:00Z");
    expect(ago("2026-12-10T11:59:50Z", now)).toBe("just now");
    expect(ago("2026-12-10T11:48:00Z", now)).toBe("12 minutes ago");
    expect(ago("2026-12-10T09:00:00Z", now)).toBe("3 hours ago");
  });

  it("adds days across month ends", () => {
    expect(addDays("2027-01-28", 4)).toBe("2027-02-01");
  });
});

describe("destination list", () => {
  it("uses valid airport codes and coordinates", () => {
    for (const d of DESTINATIONS) {
      expect(d.airport).toMatch(/^[A-Z]{3}$/);
      expect(Math.abs(d.latitude)).toBeLessThanOrEqual(90);
      expect(Math.abs(d.longitude)).toBeLessThanOrEqual(180);
    }
    expect(new Set(DESTINATIONS.map((d) => d.name)).size).toBe(DESTINATIONS.length);
    expect(HOME_AIRPORTS.every((a) => /^[A-Z]{3}$/.test(a.code))).toBe(true);
  });
});

import { priceNote } from "../lib/sources";

describe("price note", () => {
  it("says when everything is sample data", () => {
    expect(priceNote({ flights: ["sample"], stays: ["sample"] }, "sample")).toMatch(/^Sample prices for now/);
    expect(priceNote(undefined, "sample")).toMatch(/^Sample prices for now/);
  });

  it("names test fares and sample stays", () => {
    expect(priceNote({ flights: ["duffel_test"], stays: ["sample"] }, "duffel_test")).toBe(
      "Flights come from Duffel's test airline, so they aren't real fares, and stay prices are samples.",
    );
  });

  it("stays quiet when every price is live", () => {
    expect(priceNote({ flights: ["duffel"], stays: ["duffel"] }, "duffel")).toBeNull();
  });
});

import { centsToDecimal, parseAmount } from "../lib/format";

describe("amounts people type", () => {
  it("accepts the usual ways of writing money", () => {
    expect(parseAmount("240")).toBe("240.00");
    expect(parseAmount("$1,860.5")).toBe("1860.50");
    expect(parseAmount(" 12.99 ")).toBe("12.99");
  });

  it("rejects things that aren't amounts", () => {
    expect(parseAmount("")).toBeNull();
    expect(parseAmount("12.999")).toBeNull();
    expect(parseAmount("ten")).toBeNull();
    expect(parseAmount("-5")).toBeNull();
  });

  it("turns cents back into an amount", () => {
    expect(centsToDecimal(31000)).toBe("310.00");
    expect(centsToDecimal(5)).toBe("0.05");
  });
});
