// The Lovable wrapper supplies React, TanStack Start, Tailwind, path aliases,
// and development diagnostics. On Netlify, the official adapter replaces the
// wrapper's default Cloudflare/Nitro output for production deployment.
import { defineConfig } from "@lovable.dev/vite-tanstack-config";

// Netlify sets NETLIFY=true in its builds. The adapter is loaded only there:
// importing it elsewhere (Lovable preview, local dev) crashes the dev server.
const onNetlify = process.env["NETLIFY"] === "true";
const netlifyPlugins = onNetlify
  ? [(await import("@netlify/vite-plugin-tanstack-start")).default()]
  : [];

export default defineConfig({
  // Netlify's adapter owns the server build there; do not also emit a
  // Cloudflare Worker bundle from Nitro for that deployment target.
  ...(onNetlify ? { nitro: false as const } : {}),
  vite: {
    plugins: netlifyPlugins,
  },
});
