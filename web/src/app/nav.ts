// The site's navigation: what the sidebar and the command palette list, and who sees what.

import { ClipboardList, Gauge, Home, ListOrdered, Radio, Swords, Trophy, Upload, Users, type LucideIcon } from "lucide-react";
import type { Session } from "@/lib/session";

export interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  /** Whether `path` is inside this item, when a prefix match on `to` is not right. */
  match?: (path: string) => boolean;
}

export interface NavGroup {
  label: string;
  show: (s: Session) => boolean;
  items: (NavItem & { show?: (s: Session) => boolean })[];
}

const under = (prefix: string) => (path: string) => path === prefix || path.startsWith(`${prefix}/`);

export const NAV: NavGroup[] = [
  {
    label: "Compete",
    show: () => true,
    items: [
      { to: "/", label: "Overview", icon: Home, match: (p) => p === "/" },
      { to: "/ladder", label: "Ladder", icon: ListOrdered, match: (p) => under("/ladder")(p) || under("/teams")(p) },
      { to: "/matches", label: "Matches", icon: Swords, match: (p) => under("/matches")(p) || under("/series")(p) },
      { to: "/tournaments", label: "Tournaments", icon: Trophy },
    ],
  },
  {
    label: "Your team",
    show: (s) => s.via !== "none",
    items: [
      { to: "/team", label: "Team", icon: Users, match: (p) => p === "/team" },
      { to: "/submissions", label: "Submissions", icon: Upload, show: (s) => s.team !== null },
      { to: "/scrims", label: "Scrims", icon: ClipboardList, show: (s) => s.team !== null },
    ],
  },
  {
    label: "Organisers",
    show: (s) => s.isAdmin,
    items: [
      { to: "/organise", label: "Console", icon: Gauge, match: (p) => under("/organise")(p) && !under("/organise/tournaments")(p) },
      { to: "/organise/tournaments", label: "Run tournaments", icon: Radio },
    ],
  },
];

/** The groups and items this session sees. */
export function navFor(session: Session): { label: string; items: NavItem[] }[] {
  return NAV.filter((g) => g.show(session))
    .map((g) => ({ label: g.label, items: g.items.filter((i) => i.show?.(session) ?? true) }))
    .filter((g) => g.items.length > 0);
}

export function isActive(item: NavItem, path: string): boolean {
  return item.match ? item.match(path) : under(item.to)(path);
}
