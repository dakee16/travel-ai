import { describe, expect, it } from "vitest";
import app from "../src/index.js";

// The exact app Vercel serves (default export of src/index.ts).
describe("Vercel entry", () => {
  it("answers on / and /health", async () => {
    expect((await app.request("/")).status).toBe(200);
    const health = await app.request("/health");
    expect(await health.json()).toMatchObject({ ok: true });
  });

  it("keeps the API's JSON errors when mounted", async () => {
    const res = await app.request("/trips/nope");
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ error: "not_found" });
    const bad = await app.request("/trips", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
    expect(bad.status).toBe(400);
  });

  it("allows the trip link website to call it (CORS)", async () => {
    const res = await app.request("/health", { headers: { Origin: "https://example.com" } });
    expect(res.headers.get("access-control-allow-origin")).toBe("*");
  });
});
