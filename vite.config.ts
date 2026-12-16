import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import tailwindcss from "@tailwindcss/vite";
import { nitro } from "nitro/vite";
import viteReact from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import tsconfigPaths from "vite-tsconfig-paths";

/**
 * Vercel deployment configuration.
 * Nitro detects the Vercel build environment and emits Vercel Functions.
 * Keep the custom TanStack server entry: it normalizes unexpected SSR errors.
 */
// The browser needs the public Supabase URL and publishable key. Take them from VITE_* if present,
// otherwise from the server-side names, so Vercel only needs SUPABASE_URL / SUPABASE_PUBLISHABLE_KEY.
// Both values are public by design; never put the service-role key here.
const publicSupabaseUrl = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || "";
const publicSupabaseKey =
  process.env.VITE_SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_PUBLISHABLE_KEY || "";

export default defineConfig({
  define: {
    __SUPABASE_URL__: JSON.stringify(publicSupabaseUrl),
    __SUPABASE_PUBLISHABLE_KEY__: JSON.stringify(publicSupabaseKey),
  },
  plugins: [
    tanstackStart({ server: { entry: "server" } }),
    nitro(),
    viteReact(),
    tailwindcss(),
    tsconfigPaths(),
  ],
  resolve: {
    dedupe: ["react", "react-dom"],
  },
});
