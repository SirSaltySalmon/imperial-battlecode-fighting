// Development only (`npm run dev`): the component kit. Not in the production build.

import type { RouteObject } from "react-router";

export const routes: RouteObject[] = [{ path: "dev/kit", lazy: () => import("./Kit") }];
