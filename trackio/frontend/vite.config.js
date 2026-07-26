import { svelte } from "@sveltejs/vite-plugin-svelte";
import { defineConfig } from "vite";

export default defineConfig({
  base: "/",
  plugins: [svelte()],
  build: {
    chunkSizeWarningLimit: 1200,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (
            id.includes("/node_modules/highlight.js/") ||
            id.includes("/node_modules/markdown-it/") ||
            id.includes("/node_modules/linkify-it/") ||
            id.includes("/node_modules/mdurl/") ||
            id.includes("/node_modules/entities/") ||
            id.includes("/node_modules/uc.micro/")
          ) {
            return "trace-rendering";
          }
        },
      },
    },
  },
});
