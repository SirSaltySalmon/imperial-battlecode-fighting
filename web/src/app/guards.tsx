// Who may see a page. A guard renders the page, or says in the page's place what is needed to see it.

import { Lock, LogIn, Users } from "lucide-react";
import type { ReactNode } from "react";
import { Link, useLocation } from "react-router";
import { useSession } from "@/lib/app-context";
import { Button, EmptyState, ErrorNotice, Page, Skeleton } from "@/ui";

function Loading({ title }: { title: string }) {
  return (
    <Page title={title}>
      <div role="status" aria-label="Loading" className="flex flex-col gap-3">
        <Skeleton className="h-5 w-64" />
        <Skeleton className="h-32 w-full" />
      </div>
    </Page>
  );
}

function SignInFirst({ title, why }: { title: string; why: string }) {
  const { pathname, search } = useLocation();
  return (
    <Page title={title}>
      <EmptyState
        icon={<LogIn aria-hidden size={24} strokeWidth={1.5} />}
        title="Sign in to continue"
        action={
          <Button asChild variant="primary">
            <Link to={`/signin?next=${encodeURIComponent(pathname + search)}`}>Sign in</Link>
          </Button>
        }
      >
        {why}
      </EmptyState>
    </Page>
  );
}

interface GuardProps {
  /** The page's title, shown while the guard stands in for it. */
  title: string;
  children: ReactNode;
}

function useGate(title: string): { wait: ReactNode | null } {
  const { loading, error, refresh } = useSession();
  if (loading) return { wait: <Loading title={title} /> };
  if (error)
    return {
      wait: (
        <Page title={title}>
          <ErrorNotice error={error} retry={() => void refresh()} title="Could not check who is signed in" />
        </Page>
      ),
    };
  return { wait: null };
}

/** Any signed-in session: a user, or a token. */
export function RequireSignIn({ title, why = "This page is about your own account and team.", children }: GuardProps & { why?: string }) {
  const { session } = useSession();
  const { wait } = useGate(title);
  if (wait) return wait;
  if (session.via === "none") return <SignInFirst title={title} why={why} />;
  return children;
}

/** A session that belongs to a team. */
export function RequireTeam({ title, why = "This page is about your team's bot.", children }: GuardProps & { why?: string }) {
  const { session } = useSession();
  const { wait } = useGate(title);
  if (wait) return wait;
  if (session.via === "none") return <SignInFirst title={title} why={why} />;
  if (session.team === null) {
    return (
      <Page title={title}>
        <EmptyState
          icon={<Users aria-hidden size={24} strokeWidth={1.5} />}
          title={session.isAdmin && !session.user ? "The organisers' token belongs to no team" : "You are not in a team yet"}
          action={
            session.user && (
              <Button asChild variant="primary">
                <Link to="/team">Create or join a team</Link>
              </Button>
            )
          }
        >
          {why}
        </EmptyState>
      </Page>
    );
  }
  return children;
}

/** An organiser: an admin user, or the organisers' token. */
export function RequireOrganiser({ title, children }: GuardProps) {
  const { session } = useSession();
  const { wait } = useGate(title);
  if (wait) return wait;
  if (session.via === "none") return <SignInFirst title={title} why="This page is for the contest's organisers." />;
  if (!session.isAdmin) {
    return (
      <Page title={title}>
        <EmptyState icon={<Lock aria-hidden size={24} strokeWidth={1.5} />} title="Organisers only">
          Your account does not run this contest. If it should, ask an organiser to add your email.
        </EmptyState>
      </Page>
    );
  }
  return children;
}
