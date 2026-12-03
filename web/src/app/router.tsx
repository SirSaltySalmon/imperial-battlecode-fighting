// Every address of the site. Each area owns its own routes file; this only puts them inside the shell.
//
// Addresses the site must not use, because the coordinator answers them itself: /v1/…, /viewer/…, /assets/…,
// /metrics, /healthz, and anything whose last segment ends in a file extension (.json, .md, .png, …). Route by
// id, never by a name a person typed.

import { createBrowserRouter, type RouteObject } from "react-router";
import { routes as auth } from "@/routes/auth/routes";
import { routes as dev } from "@/routes/dev/routes";
import { routes as home } from "@/routes/home/routes";
import { routes as ladder } from "@/routes/ladder/routes";
import { routes as matches } from "@/routes/matches/routes";
import { routes as organiseTournaments } from "@/routes/organise-tournaments/routes";
import { routes as organise } from "@/routes/organise/routes";
import { routes as scrims } from "@/routes/scrims/routes";
import { routes as submissions } from "@/routes/submissions/routes";
import { routes as team } from "@/routes/team/routes";
import { routes as tournaments } from "@/routes/tournaments/routes";
import { AppShell } from "./AppShell";
import { NotFound, RouteError } from "./fallbacks";

const pages: RouteObject[] = [
  ...home,
  ...auth,
  ...team,
  ...submissions,
  ...scrims,
  ...ladder,
  ...matches,
  ...tournaments,
  // Before `organise`, whose own routes may end in a catch-all under /organise.
  ...organiseTournaments,
  ...organise,
  ...(import.meta.env.DEV ? dev : []),
  { path: "*", Component: NotFound },
];

export const router = createBrowserRouter([{ Component: AppShell, children: [{ ErrorBoundary: RouteError, children: pages }] }]);
