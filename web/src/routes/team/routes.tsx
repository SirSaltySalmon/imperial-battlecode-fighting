// The team page: get into a team, or see who is in it and how others get in. docs/api/auth.md, "Teams".

import type { RouteObject } from "react-router";

export const routes: RouteObject[] = [{ path: "team", lazy: () => import("./TeamPage") }];
