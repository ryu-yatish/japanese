import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      "/api": "http://127.0.0.1:3847",
    },
  },
  // Same as dev: without this, `vite preview` serves the SPA but /api/* hits the preview
  // server and returns 404 — Kanji shapes and store need the Express app on 3847.
  preview: {
    port: 4173,
    proxy: {
      "/api": "http://127.0.0.1:3847",
    },
  },
});
