import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// BrowserPod needs SharedArrayBuffer, which the browser only hands out to a
// cross-origin-isolated document. Without these two headers the Pod refuses to
// boot. Production sets the same pair via public/_headers.
const crossOriginIsolation = {
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "require-corp",
};

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    headers: crossOriginIsolation,
  },
  preview: {
    headers: crossOriginIsolation,
  },
  build: {
    target: "es2022",
    sourcemap: true,
  },
});
