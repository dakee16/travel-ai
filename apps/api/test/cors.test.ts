import { Hono } from "hono";
import { cors } from "hono/cors";
import { describe, expect, it } from "vitest";
import { corsOrigin } from "../src/cors.js";

function appWith(setting: string | undefined, logs: string[] = []) {
  const app = new Hono();
  app.use("*", cors({ origin: corsOrigin(setting, (m) => logs.push(m)), allowHeaders: ["Content-Type", "Authorization"] }));
  app.get("/health", (c) => c.json({ ok: true }));
  return app;
}

const allowedFor = async (app: Hono, origin: string) =>
  (await app.request("/health", { headers: { Origin: origin } })).headers.get("access-control-allow-origin");

describe("ALLOWED_ORIGINS", () => {
  it("allows any site when unset", async () => {
    expect(await allowedFor(appWith(undefined), "https://anything.example")).toBe("*");
  });

  it("forgives a trailing slash, capitals and spaces", async () => {
    const app = appWith(" https://Travel-Web-Kappa.vercel.app/ ");
    expect(await allowedFor(app, "https://travel-web-kappa.vercel.app")).toBe("https://travel-web-kappa.vercel.app");
  });

  it("matches Vercel preview links with a wildcard", async () => {
    const app = appWith("https://travel-web-*.vercel.app");
    expect(await allowedFor(app, "https://travel-web-git-main-dakshs-projects.vercel.app")).toBe(
      "https://travel-web-git-main-dakshs-projects.vercel.app",
    );
    expect(await allowedFor(app, "https://evil.vercel.app")).toBeNull();
    expect(await allowedFor(app, "https://travel-web-x.vercel.app.evil.com")).toBeNull();
  });

  it("blocks other sites and logs the address to add", async () => {
    const logs: string[] = [];
    const app = appWith("https://travel-web.vercel.app", logs);
    expect(await allowedFor(app, "https://travel-web-abc123.vercel.app")).toBeNull();
    expect(logs[0]).toContain("https://travel-web-abc123.vercel.app");
  });

  it("answers the browser's preflight for an allowed site", async () => {
    const res = await appWith("https://travel-web.vercel.app").request("/trips", {
      method: "OPTIONS",
      headers: { Origin: "https://travel-web.vercel.app", "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "content-type" },
    });
    expect(res.status).toBe(204);
    expect(res.headers.get("access-control-allow-origin")).toBe("https://travel-web.vercel.app");
  });
});
