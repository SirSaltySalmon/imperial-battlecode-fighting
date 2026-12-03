// Stub: the unit that owns this folder replaces it. The paths are fixed (see web/README.md).

import type { RouteObject } from "react-router";
import { Stub } from "@/app/fallbacks";

export const routes: RouteObject[] = [
  { path: "signin", element: <Stub title="Sign in" /> },
  { path: "signup", element: <Stub title="Create an account" /> },
  { path: "device", element: <Stub title="Approve a CLI sign-in" /> },
];
