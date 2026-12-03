// `/scrims`: request an unranked series and follow the team's recent ones.

import type { RouteObject } from "react-router";

export const routes: RouteObject[] = [{ path: "scrims", lazy: () => import("./Scrims") }];
