import type { NextConfig } from "next";

// The API address is built into the site. On Vercel, stop the build with a
// clear message rather than shipping a site that points at localhost.
const apiUrl = process.env.NEXT_PUBLIC_API_URL;
if (process.env.VERCEL && !/^https?:\/\/[^/]+/.test(apiUrl ?? "")) {
  throw new Error(
    `NEXT_PUBLIC_API_URL is ${apiUrl ? `"${apiUrl}", which isn't a web address` : "not set"}. ` +
      "In Vercel, open this project → Settings → Environment Variables, set NEXT_PUBLIC_API_URL to the API's address " +
      "(like https://travel-api-sigma.vercel.app) for Production and Preview, then redeploy.",
  );
}

const config: NextConfig = {
  // Workspace packages ship TypeScript source; Next compiles them.
  transpilePackages: ["@tragent/ui", "@tragent/shared"],
  poweredByHeader: false,
};

export default config;
