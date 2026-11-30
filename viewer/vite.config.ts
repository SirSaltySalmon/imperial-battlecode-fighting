import { defineConfig } from "vitest/config";

// `base: "./"` keeps every asset URL relative, so the built `dist/` works at `/` (`ibc view`), at `/viewer/`
// (the coordinator) and from any other directory of a static host. JSX is compiled by Vite's esbuild from
// the `jsx` setting in tsconfig.json, so no React plugin is needed.
export default defineConfig({
  base: "./",
  build: { target: "es2022", sourcemap: false },
  test: { environment: "node", include: ["test/**/*.test.ts"] },
});
