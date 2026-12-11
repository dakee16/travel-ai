import type { NextConfig } from "next";

const config: NextConfig = {
  // Workspace packages ship TypeScript source; Next compiles them.
  transpilePackages: ["@tragent/ui", "@tragent/shared"],
  poweredByHeader: false,
};

export default config;
