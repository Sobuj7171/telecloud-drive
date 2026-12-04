import path from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";
import { inspectAttr } from "kimi-plugin-inspect-react";

export default defineConfig({
  base: "./",
  plugins: [
    inspectAttr(),
    react(),
    VitePWA({
      registerType: "autoUpdate",
      includeAssets: ["favicon.svg"],
      manifest: {
        name: "TeleCloud — Telegram Cloud Drive",
        short_name: "TeleCloud",
        description: "Secure personal drive backed up to Telegram Saved Messages",
        theme_color: "#0a0d0c",
        background_color: "#0a0d0c",
        display: "standalone",
        start_url: "./",
        icons: [
          { src: "favicon.svg", sizes: "any", type: "image/svg+xml" },
          { src: "favicon.svg", sizes: "any", type: "image/svg+xml", purpose: "maskable" },
        ],
      },
      workbox: { navigateFallback: "index.html", maximumFileSizeToCacheInBytes: 5000000 },
    }),
  ],
  server: { port: 3000 },
  resolve: { alias: { "@": path.resolve(__dirname, "./src") } },
  build: { chunkSizeWarningLimit: 1600 },
});
