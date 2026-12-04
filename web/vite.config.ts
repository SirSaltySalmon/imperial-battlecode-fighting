import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

// The coordinator serves `dist/` at `/` and answers `index.html` for client routes such as `/ladder` or
// `/device?code=…`, so asset URLs are absolute (`base: "/"`): relative ones would break below a nested path.
// `npm run dev` proxies the API and the viewer to a running coordinator (IBC_COORDINATOR, default :8080).
const coordinator = process.env.IBC_COORDINATOR ?? "http://127.0.0.1:8080";

const vendorGroups: [string, RegExp][] = [
  ["react", /node_modules\/(react|react-dom|scheduler|react-router)\//],
  ["radix", /node_modules\/(radix-ui|@radix-ui|cmdk|@floating-ui|aria-hidden|react-remove-scroll[^/]*|use-sidecar|use-callback-ref)\//],
  ["motion", /node_modules\/(motion|framer-motion|motion-dom|motion-utils)\//],
  ["query", /node_modules\/@tanstack\//],
  ["icons", /node_modules\/lucide-react\//],
];

function vendorChunk(id: string): string | undefined {
  const path = id.replace(/\\/g, "/");
  for (const [name, test] of vendorGroups) if (test.test(path)) return `vendor-${name}`;
  return undefined;
}

export default defineConfig({
  base: "/",
  plugins: [react(), tailwindcss()],
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  build: {
    target: "es2022",
    sourcemap: false,
    // Routes are lazy already; what is left in the entry is the libraries. One chunk per library family
    // keeps each under Vite's 500 kB warning and lets the browser cache them across deploys of our code.
    rollupOptions: { output: { manualChunks: vendorChunk } },
  },
  server: {
    proxy: {
      "/v1": coordinator,
      "/viewer": coordinator,
    },
  },
  // Tests run in node. A component test opts into a DOM with `// @vitest-environment jsdom` on its first line.
  test: { environment: "node", include: ["test/**/*.test.{ts,tsx}"] },
});
