import { Command } from "cmdk";
import { LogIn, LogOut, Monitor, Moon, Sun, Users } from "lucide-react";
import type { ReactNode } from "react";
import { useNavigate } from "react-router";
import { useSession } from "@/lib/app-context";
import { useLadder } from "@/lib/queries";
import { navFor } from "./nav";
import type { ThemeChoice } from "./theme";

const item =
  "flex h-9 cursor-pointer items-center gap-2.5 rounded-sm px-2.5 text-base text-ink select-none data-[selected=true]:bg-accent-soft";
const heading = "[&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:pt-2 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-ink-3";

function Row({ icon, onSelect, value, children }: { icon: ReactNode; onSelect: () => void; value?: string; children: ReactNode }) {
  return (
    <Command.Item className={item} onSelect={onSelect} value={value}>
      <span className="text-ink-3">{icon}</span>
      {children}
    </Command.Item>
  );
}

/**
 * Ctrl/⌘ K: every page this session can open, every team on the ladder, and a few actions. Opened from the
 * keyboard, so it appears at once: no animation.
 */
export function CommandPalette({ open, onOpenChange, setTheme }: { open: boolean; onOpenChange: (open: boolean) => void; setTheme: (choice: ThemeChoice) => void }) {
  const navigate = useNavigate();
  const { session, signOut } = useSession();
  const ladder = useLadder().data ?? [];
  const go = (to: string) => {
    onOpenChange(false);
    navigate(to);
  };
  const act = (fn: () => void) => () => {
    onOpenChange(false);
    fn();
  };
  return (
    <Command.Dialog
      open={open}
      onOpenChange={onOpenChange}
      label="Go to a page or a team"
      overlayClassName="fixed inset-0 z-40 bg-scrim"
      contentClassName="fixed top-[14dvh] left-1/2 z-40 w-[calc(100vw-2rem)] max-w-xl -translate-x-1/2 overflow-hidden rounded-lg bg-raised shadow-overlay"
    >
      <Command.Input placeholder="Go to a page or a team…" className="h-12 w-full border-b border-line bg-transparent px-4 text-lg text-ink outline-none placeholder:text-ink-3" />
      <Command.List className="max-h-[52dvh] overflow-y-auto overscroll-contain p-1.5">
        <Command.Empty className="px-2.5 py-6 text-center text-base text-ink-3">Nothing matches. Try a team name or a page.</Command.Empty>
        {navFor(session).map((group) => (
          <Command.Group key={group.label} heading={group.label} className={heading}>
            {group.items.map((n) => (
              <Row key={n.to} icon={<n.icon aria-hidden size={16} strokeWidth={1.5} />} onSelect={() => go(n.to)}>
                {n.label}
              </Row>
            ))}
          </Command.Group>
        ))}
        {ladder.length > 0 && (
          <Command.Group heading="Teams" className={heading}>
            {ladder.map((row) => (
              <Row key={row.team_id} value={`team ${row.team_name} ${row.team_id}`} icon={<Users aria-hidden size={16} strokeWidth={1.5} />} onSelect={() => go(`/teams/${encodeURIComponent(row.team_id)}`)}>
                <span className="min-w-0 flex-1 truncate">{row.team_name}</span>
                <span className="nums text-sm text-ink-3">#{row.rank}</span>
              </Row>
            ))}
          </Command.Group>
        )}
        <Command.Group heading="Actions" className={heading}>
          <Row icon={<Sun aria-hidden size={16} strokeWidth={1.5} />} onSelect={act(() => setTheme("light"))}>
            Use the light theme
          </Row>
          <Row icon={<Moon aria-hidden size={16} strokeWidth={1.5} />} onSelect={act(() => setTheme("dark"))}>
            Use the dark theme
          </Row>
          <Row icon={<Monitor aria-hidden size={16} strokeWidth={1.5} />} onSelect={act(() => setTheme("system"))}>
            Follow the system theme
          </Row>
          {session.via === "none" ? (
            <Row icon={<LogIn aria-hidden size={16} strokeWidth={1.5} />} onSelect={() => go("/signin")}>
              Sign in
            </Row>
          ) : (
            <Row icon={<LogOut aria-hidden size={16} strokeWidth={1.5} />} onSelect={act(() => void signOut().then(() => navigate("/")))}>
              Sign out
            </Row>
          )}
        </Command.Group>
      </Command.List>
    </Command.Dialog>
  );
}
