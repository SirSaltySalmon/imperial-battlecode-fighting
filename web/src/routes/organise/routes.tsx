// The organisers' console. /organise/tournaments and below belong to routes/organise-tournaments, which the
// router lists first; nothing here may match them, so there is no catch-all.

import type { RouteObject } from "react-router";

export const routes: RouteObject[] = [
  { path: "organise", lazy: () => import("./Overview") },
  { path: "organise/flags", lazy: () => import("./Flags") },
  { path: "organise/sanctions", lazy: () => import("./Sanctions") },
  { path: "organise/workers", lazy: () => import("./Workers") },
  { path: "organise/jobs/:jobId", lazy: () => import("./JobDetail") },
  { path: "organise/audit", lazy: () => import("./Audit") },
];
