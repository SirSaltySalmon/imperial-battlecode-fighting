import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { NavLink } from "react-router";
import { cn } from "@/lib/cn";

export interface Crumb {
  label: string;
  /** Omitted on the last crumb: the page you are on. */
  to?: string;
}

interface PageMeta {
  crumbs: Crumb[];
  setCrumbs: (crumbs: Crumb[]) => void;
}

const PageContext = createContext<PageMeta | null>(null);

/** Holds what the current page says about itself, for the context bar to show. Mounted once by the shell. */
export function PageMetaProvider({ children }: { children: ReactNode }) {
  const [crumbs, setCrumbs] = useState<Crumb[]>([]);
  const value = useMemo(() => ({ crumbs, setCrumbs }), [crumbs]);
  return <PageContext.Provider value={value}>{children}</PageContext.Provider>;
}

export function useCrumbs(): Crumb[] {
  return useContext(PageContext)?.crumbs ?? [];
}

const SITE = "Imperial Battlecode";

const widths = { form: "max-w-form", prose: "max-w-prose", page: "max-w-page", full: "max-w-none" } as const;

export interface PageProps {
  /** The page's `h1`, its browser title and, by default, its last breadcrumb. */
  title: string;
  /** One or two sentences under the title: what this page is for. */
  description?: ReactNode;
  /** Tags or facts beside the title: a status, a format. */
  meta?: ReactNode;
  /** The page's actions, right of the title. One primary at most. */
  actions?: ReactNode;
  /** The trail above this page. The last one is added from `title` unless you give it. */
  crumbs?: Crumb[];
  /** `page` (70rem) for most; `form` for a single form; `prose` for reading; `full` for brackets and wide tables. */
  width?: keyof typeof widths;
  /** Put nothing above the content: the page draws its own heading (the signed-out home page). */
  bare?: boolean;
  children: ReactNode;
}

/**
 * Every route renders one `Page`. It sets the browser title and the breadcrumbs, draws the heading, and gives
 * the content its width and rhythm (24px between blocks).
 */
export function Page({ title, description, meta, actions, crumbs, width = "page", bare = false, children }: PageProps) {
  const ctx = useContext(PageContext);
  const trail = useMemo(() => {
    const given = crumbs ?? [];
    return given.at(-1)?.to === undefined && given.length > 0 ? given : [...given, { label: title }];
    // The crumbs are compared by content: pages pass a fresh array on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(crumbs), title]);
  const setCrumbs = ctx?.setCrumbs;
  useEffect(() => {
    document.title = `${title} · ${SITE}`;
    setCrumbs?.(trail);
  }, [title, trail, setCrumbs]);

  return (
    <div className={cn("mx-auto flex w-full flex-col gap-6 px-4 py-6 sm:px-6", widths[width])}>
      {!bare && (
        <header className="flex flex-wrap items-start gap-x-6 gap-y-3">
          <div className="min-w-0 flex-1 basis-64">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <h1 className="text-2xl font-semibold text-ink">{title}</h1>
              {meta && <div className="flex flex-wrap items-center gap-1.5">{meta}</div>}
            </div>
            {description && <p className="mt-1 max-w-prose text-base text-ink-2">{description}</p>}
          </div>
          {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
        </header>
      )}
      {children}
    </div>
  );
}

export interface TabItem {
  to: string;
  label: string;
  /** Match only the exact path (for the first tab of a section). */
  end?: boolean;
}

/** Sections of one area as links: each tab is a URL, so it can be opened in a new tab and shared. */
export function TabNav({ label, tabs, className }: { label: string; tabs: TabItem[]; className?: string }) {
  return (
    <nav aria-label={label} className={cn("-mb-2 flex gap-5 overflow-x-auto border-b border-line", className)}>
      {tabs.map((t) => (
        <NavLink
          key={t.to}
          to={t.to}
          end={t.end}
          className={({ isActive }) =>
            cn(
              "-mb-px border-b-2 pt-1 pb-2 text-base whitespace-nowrap transition-colors duration-120 ease-out",
              isActive ? "border-accent-text font-medium text-ink" : "border-transparent text-ink-3 hover:text-ink",
            )
          }
        >
          {t.label}
        </NavLink>
      ))}
    </nav>
  );
}
