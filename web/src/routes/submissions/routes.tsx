// `/submissions`: the team's versions, the upload form and the choice of live version.

import type { RouteObject } from "react-router";

export const routes: RouteObject[] = [{ path: "submissions", lazy: () => import("./Submissions") }];
