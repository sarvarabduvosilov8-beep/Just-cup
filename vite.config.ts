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
export default defineConfig({
  plugins: [
    tanstackStart({ server: { entry: "server" } }),
    nitro(),
    viteReact(),
    tailwindcss(),
    tsconfigPaths(),
  ],
  resolve: {
    dedupe: ["react", "react-dom"],
    alias: {
      // The package's Node entry (index-node.js) requires the optional native "canvas" package,
      // which is unnecessary here: the same universal build is used for SSR and browser.
      konva: "konva/lib/index.js",
    },
  },
});
