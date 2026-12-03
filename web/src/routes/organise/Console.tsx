// The frame of every console page: the organiser guard, the page heading and the console's tabs.

import type { ReactNode } from "react";
import { RequireOrganiser } from "@/app/guards";
import { Page, TabNav, type Crumb, type PageProps, type TabItem } from "@/ui";

const TABS: TabItem[] = [
  { to: "/organise", label: "Overview", end: true },
  { to: "/organise/flags", label: "Flags" },
  { to: "/organise/sanctions", label: "Sanctions" },
  { to: "/organise/workers", label: "Workers and queue" },
  { to: "/organise/audit", label: "Audit log" },
  { to: "/organise/tournaments", label: "Tournaments" },
];

const CONSOLE: Crumb = { label: "Console", to: "/organise" };

export function ConsolePage({
  title,
  crumbs,
  tabs = true,
  children,
  ...rest
}: Omit<PageProps, "crumbs"> & { crumbs?: Crumb[]; tabs?: boolean; children: ReactNode }) {
  return (
    <RequireOrganiser title={title}>
      <Page title={title} crumbs={title === "Console" ? [] : [CONSOLE, ...(crumbs ?? [])]} {...rest}>
        {tabs && <TabNav label="Console sections" tabs={TABS} />}
        {children}
      </Page>
    </RequireOrganiser>
  );
}
