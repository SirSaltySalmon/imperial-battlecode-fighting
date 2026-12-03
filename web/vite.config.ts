import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

// The coordinator serves `dist/` at `/` and answers `index.html` for client routes such as `/ladder` or
// `/device?code=…`, so asset URLs are absolute (`base: "/"`): relative ones would break below a nested path.
// `npm run dev` proxies the API and the viewer to a running coordinator (IBC_COORDINATOR, default :8080).
const coordinator = process.env.IBC_COORDINATOR ?? "http://127.0.0.1:8080";

export default defineConfig({
  base: "/",
  plugins: [react(), tailwindcss()],
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  build: { target: "es2022", sourcemap: false },
  server: {
    proxy: {
      "/v1": coordinator,
      "/viewer": coordinator,
    },
  },
  // Tests run in node. A component test opts into a DOM with `// @vitest-environment jsdom` on its first line.
  test: { environment: "node", include: ["test/**/*.test.{ts,tsx}"] },
});
