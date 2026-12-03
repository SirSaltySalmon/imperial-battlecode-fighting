// Stub: the unit that owns this folder replaces it. The paths are fixed (see web/README.md).

import type { RouteObject } from "react-router";
import { Stub } from "@/app/fallbacks";

export const routes: RouteObject[] = [
  { path: "matches", element: <Stub title="Matches" /> },
  { path: "matches/:id", element: <Stub title="Match" /> },
  { path: "series/:id", element: <Stub title="Series" /> },
];
