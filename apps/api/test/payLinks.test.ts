import { describe, expect, it } from "vitest";
import { cleanHandles, payHandlesSchema, payLinks } from "../src/payLinks.js";

const parse = (input: Record<string, string>) => cleanHandles(payHandlesSchema.parse(input));

describe("payment handles", () => {
  it("accepts what people paste", () => {
    expect(parse({ venmo: "@maya-r", paypal: "https://www.paypal.me/MayaR", cashapp: "$MayaR" })).toEqual({
      venmo: "maya-r",
      paypal: "MayaR",
      cashapp: "MayaR",
    });
    expect(parse({ venmo: "venmo.com/u/maya_r", paypal: "paypal.me/MayaR/25", cashapp: "cash.app/$MayaR" })).toEqual({
      venmo: "maya_r",
      paypal: "MayaR",
      cashapp: "MayaR",
    });
  });

  it("drops empty ones and rejects nonsense", () => {
    expect(parse({ venmo: "", paypal: " " })).toEqual({});
    expect(() => parse({ paypal: "maya r!" })).toThrow(/paypal\.me\/MayaR/);
    expect(() => parse({ cashapp: "$1abc" })).toThrow();
  });
});

describe("pay links", () => {
  it("fill in the amount and a note", () => {
    const links = payLinks({ venmo: "maya-r", paypal: "MayaR", cashapp: "MayaR" }, 33000, "USD", "Tragent: VEGAA");
    expect(links.venmo).toBe("https://venmo.com/maya-r?txn=pay&amount=330.00&note=Tragent%3A+VEGAA");
    expect(links.paypal).toBe("https://paypal.me/MayaR/330.00USD");
    expect(links.cashapp).toBe("https://cash.app/$MayaR/330.00");
  });

  it("only offer Venmo and Cash App for US dollars", () => {
    expect(payLinks({ venmo: "maya-r", paypal: "MayaR", cashapp: "MayaR" }, 1000, "EUR", "x")).toEqual({
      paypal: "https://paypal.me/MayaR/10.00EUR",
    });
  });
});
