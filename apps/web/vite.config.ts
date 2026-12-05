import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { serverOnlyGuard } from "./vite/server-only-guard.ts";

// Host development: the Vite proxy keeps API and Socket.IO same-origin.
// In Docker development nginx does the proxying instead.
const apiTarget = process.env.VITE_API_PROXY ?? "http://127.0.0.1:3000";
const hmrClientPort = process.env.VITE_HMR_CLIENT_PORT ? Number(process.env.VITE_HMR_CLIENT_PORT) : undefined;

export default defineConfig({
  // The guard keeps server-only packages (games/*, game-engine, database) out of the client bundle.
  plugins: [serverOnlyGuard(fileURLToPath(new URL("../..", import.meta.url))), react(), tailwindcss()],
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  server: {
    port: 5173,
    strictPort: true,
    hmr: hmrClientPort ? { clientPort: hmrClientPort } : undefined,
    proxy: {
      "/api": { target: apiTarget },
      "/socket.io": { target: apiTarget, ws: true },
    },
  },
  build: {
    target: "es2022",
    sourcemap: false,
    // The entry chunk is React DOM + router + query + zod (~170 kB gzip); signed-in pages are lazy chunks.
    chunkSizeWarningLimit: 600,
  },
});
