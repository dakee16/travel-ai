// Bundles the API (and the workspace packages it uses) into dist/index.js for
// Vercel. Hono stays an import so Vercel's Hono preset recognises the entry.
import { build } from "esbuild";

await build({
  entryPoints: ["src/index.ts"],
  outfile: "dist/index.js",
  bundle: true,
  platform: "node",
  target: "node22",
  format: "esm",
  external: ["hono", "hono/*", "pg-native"],
  sourcemap: true,
  logLevel: "info",
  // Bundled CommonJS dependencies may call require(); give them one in ESM.
  banner: { js: "import { createRequire as __tragentCreateRequire } from 'node:module'; const require = __tragentCreateRequire(import.meta.url);" },
});
