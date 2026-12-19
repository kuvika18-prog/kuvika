// The Lovable wrapper supplies React, TanStack Start, Tailwind, path aliases,
// and development diagnostics. Netlify's official adapter replaces the
// wrapper's default Cloudflare/Nitro output for production deployment.
import netlify from "@netlify/vite-plugin-tanstack-start";
import { defineConfig } from "@lovable.dev/vite-tanstack-config";

export default defineConfig({
  // Netlify's adapter owns the server build; do not emit a Cloudflare Worker
  // bundle from Nitro for this deployment target.
  nitro: false,
  vite: {
    plugins: [netlify()],
  },
});
