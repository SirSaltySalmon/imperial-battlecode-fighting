// The organisers' tournament pages: the list and the create form, the run sheet of one tournament, and the
// watch page a held pairing is streamed from.

import type { RouteObject } from "react-router";

export const routes: RouteObject[] = [
  { path: "organise/tournaments", lazy: () => import("./ListPage") },
  { path: "organise/tournaments/:id", lazy: () => import("./RunSheetPage") },
  { path: "organise/tournaments/:id/watch/:idx", lazy: () => import("./WatchPage") },
];
