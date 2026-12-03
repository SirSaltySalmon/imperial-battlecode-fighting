// The ladder and the public profile of a team. The paths are fixed (see web/README.md).

import type { RouteObject } from "react-router";

export const routes: RouteObject[] = [
  { path: "ladder", lazy: () => import("./Ladder") },
  { path: "teams/:id", lazy: () => import("./TeamProfile") },
];
