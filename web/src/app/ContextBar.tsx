import { ChevronDown, ChevronRight, LogOut, Menu as MenuIcon, Moon, Search, Sun, Users } from "lucide-react";
import { Fragment } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { useSession } from "@/lib/app-context";
import { cn } from "@/lib/cn";
import { formatTime } from "@/lib/format";
import { usePatch, useTeamInfo, useTournaments } from "@/lib/queries";
import { displayName } from "@/lib/session";
import { Button, IconButton, Kbd, Menu, MenuItem, MenuLabel, MenuSeparator, Mono, Tag, Tooltip } from "@/ui";
import { useCrumbs } from "@/ui/Page";
import type { Theme } from "./theme";

function Breadcrumbs() {
  const crumbs = useCrumbs();
  return (
    <nav aria-label="Breadcrumb" className="min-w-0 flex-1">
      <ol className="flex min-w-0 items-center gap-1.5 text-base">
        {crumbs.map((c, i) => (
          // Below `sm` there is room for one crumb: the page itself.
          <Fragment key={`${i}-${c.label}`}>
            {i > 0 && <ChevronRight aria-hidden size={14} strokeWidth={1.5} className="hidden shrink-0 text-ink-4 sm:block" />}
            <li className={cn("min-w-0", i < crumbs.length - 1 && "hidden sm:block")}>
              {c.to ? (
                <Link to={c.to} className="block truncate text-ink-3 hover:text-ink">
                  {c.label}
                </Link>
              ) : (
                <span aria-current="page" className="block truncate font-medium text-ink">
                  {c.label}
                </span>
              )}
            </li>
          </Fragment>
        ))}
      </ol>
    </nav>
  );
}

/**
 * What the league is doing right now, on every page: quiet when all is well. It speaks up when ranked play is
 * paused for a tournament, and when the signed-in team's live version can no longer play.
 */
function LeagueStatus() {
  const patch = usePatch().data?.patch;
  const paused = useTournaments().data?.ranked_paused_until ?? null;
  const team = useTeamInfo().data;
  const liveProblem = team && (team.live_submission === null || (team.live_status !== null && team.live_status !== "ok"));
  return (
    <div className="hidden items-center gap-3 md:flex">
      {liveProblem && (
        <Link to="/submissions">
          <Tag tone="warn">{team.live_submission === null ? "No live version" : "Live version cannot play"}</Tag>
        </Link>
      )}
      {paused && Date.parse(paused) > Date.now() && <Tag tone="warn">Ranked paused until {formatTime(paused).slice(11)}</Tag>}
      {patch && (
        <Tooltip label="The patch every match is played on: engine version and ruleset hash.">
          <span className="text-sm text-ink-3">
            Patch{" "}
            <Mono>
              {patch.engine}·{patch.ruleset_hash.slice(0, 8)}
            </Mono>
          </span>
        </Tooltip>
      )}
    </div>
  );
}

function Account() {
  const { session, loading, signOut } = useSession();
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  if (loading) return <div className="h-8 w-20" />;
  if (session.via === "none") {
    const next = pathname === "/" || pathname.startsWith("/sign") ? "" : `?next=${encodeURIComponent(pathname + search)}`;
    return (
      <Button asChild>
        <Link to={`/signin${next}`}>Sign in</Link>
      </Button>
    );
  }
  return (
    <Menu
      trigger={
        <Button variant="ghost" className="max-w-48 gap-1 px-2">
          <span className="truncate">{displayName(session)}</span>
          <ChevronDown aria-hidden size={14} strokeWidth={1.5} className="shrink-0 text-ink-3" />
        </Button>
      }
    >
      <MenuLabel>{session.user?.email ?? (session.via === "token" ? "Signed in with a token" : "")}</MenuLabel>
      <MenuItem icon={<Users aria-hidden size={16} strokeWidth={1.5} />} onSelect={() => navigate("/team")}>
        {session.team ? session.team.name : "Create or join a team"}
      </MenuItem>
      <MenuSeparator />
      <MenuItem
        icon={<LogOut aria-hidden size={16} strokeWidth={1.5} />}
        onSelect={() => {
          void signOut().then(() => navigate("/"));
        }}
      >
        Sign out
      </MenuItem>
    </Menu>
  );
}

export function ContextBar({
  theme,
  onToggleTheme,
  onOpenNav,
  onOpenPalette,
}: {
  theme: Theme;
  onToggleTheme: () => void;
  onOpenNav: () => void;
  onOpenPalette: () => void;
}) {
  const mac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
  return (
    <header className="sticky top-0 z-20 flex h-12 shrink-0 items-center gap-3 border-b border-line bg-canvas px-3 sm:px-6">
      <IconButton label="Open navigation" className="lg:hidden" onClick={onOpenNav}>
        <MenuIcon aria-hidden size={16} strokeWidth={1.5} />
      </IconButton>
      <Breadcrumbs />
      <LeagueStatus />
      <button
        type="button"
        onClick={onOpenPalette}
        className="hidden h-8 w-52 items-center gap-2 rounded-sm border border-line bg-surface px-2.5 text-base text-ink-3 transition-colors duration-120 ease-out hover:border-line-strong hover:text-ink-2 sm:flex"
      >
        <Search aria-hidden size={16} strokeWidth={1.5} />
        <span className="flex-1 text-left">Go to…</span>
        <Kbd>{mac ? "⌘" : "Ctrl"}</Kbd>
        <Kbd>K</Kbd>
      </button>
      <IconButton label="Search and go to" className="sm:hidden" onClick={onOpenPalette}>
        <Search aria-hidden size={16} strokeWidth={1.5} />
      </IconButton>
      <IconButton label={theme === "dark" ? "Switch to the light theme" : "Switch to the dark theme"} onClick={onToggleTheme}>
        {theme === "dark" ? <Sun aria-hidden size={16} strokeWidth={1.5} /> : <Moon aria-hidden size={16} strokeWidth={1.5} />}
      </IconButton>
      <Account />
    </header>
  );
}
