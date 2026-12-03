// Tournaments as the public sees them. The paths are fixed (see web/README.md).

import type { RouteObject } from "react-router";

export const routes: RouteObject[] = [
  { path: "tournaments", lazy: () => import("./List") },
  { path: "tournaments/:id", lazy: () => import("./Detail") },
];
