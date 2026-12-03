// The overview at `/` (web/README.md, "Addresses"). Its page changes with who is looking: see Home.tsx.

import type { RouteObject } from "react-router";

export const routes: RouteObject[] = [{ index: true, lazy: () => import("./Home") }];
