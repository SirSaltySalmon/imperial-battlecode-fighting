// What has been played: the list of series, one series, and the page that plays one game.

import type { RouteObject } from "react-router";

export const routes: RouteObject[] = [
  { path: "matches", lazy: () => import("./Matches") },
  { path: "matches/:id", lazy: () => import("./Match") },
  { path: "series/:id", lazy: () => import("./Series") },
];
