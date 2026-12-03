// Accounts: signing in, creating an account, and approving a CLI sign-in (`ibc login` links to /device).

import type { RouteObject } from "react-router";

export const routes: RouteObject[] = [
  { path: "signin", lazy: () => import("./SignIn") },
  { path: "signup", lazy: () => import("./SignUp") },
  { path: "device", lazy: () => import("./Device") },
];
