import { z } from "zod";

/**
 * How someone likes to get paid back. Tragent never touches the money: these
 * just build links that open Venmo, PayPal or Cash App with the amount filled in.
 */
export interface PayHandles {
  venmo?: string;
  paypal?: string;
  cashapp?: string;
}

/** Accepts what people paste: "@maya-r", "venmo.com/u/maya-r", "paypal.me/MayaR", "$MayaR", "cash.app/$MayaR". */
const handle = (clean: (s: string) => string, pattern: RegExp, example: string) =>
  z
    .string()
    .trim()
    .max(100)
    .transform(clean)
    .refine((s) => s === "" || pattern.test(s), `That doesn't look right. Try something like ${example}.`)
    .optional();

const stripUrl = (s: string, host: RegExp) => s.replace(/^https?:\/\//i, "").replace(/^www\./i, "").replace(host, "");

export const payHandlesSchema = z.object({
  // Venmo usernames: letters, numbers, hyphens and underscores.
  venmo: handle((s) => stripUrl(s, /^(account\.)?venmo\.com\/(u\/)?/i).replace(/^@/, ""), /^[A-Za-z0-9_-]{2,30}$/, "@maya-r"),
  // PayPal.Me names: letters and numbers only, up to 20.
  paypal: handle((s) => stripUrl(s, /^paypal\.me\//i).replace(/\/.*$/, ""), /^[A-Za-z0-9]{1,20}$/, "paypal.me/MayaR"),
  // $Cashtags: start with a letter, up to 20 characters.
  cashapp: handle((s) => stripUrl(s, /^cash\.app\//i).replace(/^\$/, ""), /^[A-Za-z][A-Za-z0-9_-]{0,19}$/, "$MayaR"),
});

/** Drops empty handles. */
export function cleanHandles(input: z.infer<typeof payHandlesSchema>): PayHandles {
  const out: PayHandles = {};
  if (input.venmo) out.venmo = input.venmo;
  if (input.paypal) out.paypal = input.paypal;
  if (input.cashapp) out.cashapp = input.cashapp;
  return out;
}

/** Links that open each app ready to pay `amountMinor`. Venmo and Cash App only take US dollars. */
export function payLinks(h: PayHandles, amountMinor: number, currency: string, note: string) {
  const amount = (amountMinor / 100).toFixed(2);
  const links: { venmo?: string; paypal?: string; cashapp?: string } = {};
  if (h.venmo && currency === "USD") {
    const url = new URL(`https://venmo.com/${encodeURIComponent(h.venmo)}`);
    url.search = new URLSearchParams({ txn: "pay", amount, note }).toString();
    links.venmo = url.toString();
  }
  if (h.paypal) links.paypal = `https://paypal.me/${encodeURIComponent(h.paypal)}/${amount}${currency}`;
  if (h.cashapp && currency === "USD") links.cashapp = `https://cash.app/$${encodeURIComponent(h.cashapp)}/${amount}`;
  return links;
}
