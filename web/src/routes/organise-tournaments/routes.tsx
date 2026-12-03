// Stub: the unit that owns this folder replaces it. The paths are fixed (see web/README.md).

import type { RouteObject } from "react-router";
import { Stub } from "@/app/fallbacks";

export const routes: RouteObject[] = [
  { path: "organise/tournaments", element: <Stub title="Run tournaments" /> },
  { path: "organise/tournaments/:id", element: <Stub title="Run a tournament" /> },
  { path: "organise/tournaments/:id/watch/:idx", element: <Stub title="Watch a pairing" /> },
];
