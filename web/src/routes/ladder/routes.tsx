// Stub: the unit that owns this folder replaces it. The paths are fixed (see web/README.md).

import type { RouteObject } from "react-router";
import { Stub } from "@/app/fallbacks";

export const routes: RouteObject[] = [
  { path: "ladder", element: <Stub title="Ladder" /> },
  { path: "teams/:id", element: <Stub title="Team" /> },
];
