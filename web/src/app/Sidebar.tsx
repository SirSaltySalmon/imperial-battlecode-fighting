import { MonitorPlay } from "lucide-react";
import { Link, useLocation } from "react-router";
import { useSession } from "@/lib/app-context";
import { cn } from "@/lib/cn";
import { isActive, navFor } from "./nav";

/** Two squares facing each other across a diagonal: the two sides of a duel, in their own colours. */
export function Mark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" aria-hidden className={cn("size-5 shrink-0", className)}>
      <rect x="2" y="2" width="9" height="9" rx="1.5" className="fill-ember" />
      <rect x="9" y="9" width="9" height="9" rx="1.5" className="fill-tide" />
      <rect x="9" y="9" width="2" height="2" className="fill-ink" />
    </svg>
  );
}

const row = "flex h-8 items-center gap-2.5 rounded-sm px-2 text-base transition-colors duration-120 ease-out";

/** The navigation itself: the sidebar on a wide screen, the drawer's content on a narrow one. */
export function SidebarNav({ onNavigate }: { onNavigate?: () => void }) {
  const { session } = useSession();
  const { pathname } = useLocation();
  return (
    <div className="flex h-full flex-col">
      <Link to="/" onClick={onNavigate} className="flex h-12 shrink-0 items-center gap-2.5 px-4 text-base font-semibold text-ink">
        <Mark />
        Imperial Battlecode
      </Link>
      <nav aria-label="Main" className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-2 py-3">
        {navFor(session).map((group) => (
          <div key={group.label} className="flex flex-col gap-0.5">
            <h2 className="px-2 pb-1 text-xs font-medium text-ink-3">{group.label}</h2>
            {group.items.map((item) => {
              const active = isActive(item, pathname);
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  onClick={onNavigate}
                  aria-current={active ? "page" : undefined}
                  className={cn(row, active ? "bg-accent-soft font-medium text-ink" : "text-ink-2 hover:bg-wash hover:text-ink")}
                >
                  <item.icon aria-hidden size={16} strokeWidth={active ? 1.75 : 1.5} className={active ? "text-accent-text" : "text-ink-3"} />
                  {item.label}
                </Link>
              );
            })}
          </div>
        ))}
      </nav>
      <div className="shrink-0 border-t border-line p-2">
        <a href="/viewer/" className={cn(row, "text-ink-2 hover:bg-wash hover:text-ink")}>
          <MonitorPlay aria-hidden size={16} strokeWidth={1.5} className="text-ink-3" />
          Replay viewer
        </a>
      </div>
    </div>
  );
}
