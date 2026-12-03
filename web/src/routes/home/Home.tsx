// The overview at `/`. Three pages in one, by who is looking:
// - signed out: what this is and how to start (an introduction, the quick start, the live ladder);
// - signed in without a team: what to do next (join or create a team), with the quick start in reach;
// - with a team: where the team stands and what needs doing (a dashboard). An organiser without a team gets
//   the organisers' pages instead of the team's parts.
// Every section loads and fails on its own.

import type { ReactNode } from "react";
import { Link } from "react-router";
import type { TeamRef } from "@/lib/api";
import { useSession } from "@/lib/app-context";
import { cn } from "@/lib/cn";
import { useTournaments } from "@/lib/queries";
import { displayName } from "@/lib/session";
import { Button, ErrorNotice, Notice, Page, Skeleton, TextLink } from "@/ui";
import { Attention } from "./Attention";
import { LadderTop } from "./LadderTop";
import { currentTournament } from "./logic";
import { Organising } from "./Organising";
import { QuickStart } from "./QuickStart";
import { RecentSeries } from "./RecentSeries";
import { Standing } from "./Standing";
import { TournamentNow } from "./TournamentNow";

const TITLE = "Overview";

/** Main content and a narrower column beside it from `lg` up; one column below. */
function TwoColumns({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_24rem]", className)}>{children}</div>;
}

function Column({ children }: { children: ReactNode }) {
  return <div className="flex min-w-0 flex-col gap-6">{children}</div>;
}

function SignedOut() {
  return (
    <Page title={TITLE} bare>
      <header className="flex max-w-prose flex-col gap-3">
        <h1 className="text-3xl font-semibold text-ink">Imperial Battlecode</h1>
        <p className="text-lg text-ink-2">
          A contest for bots that fight. You write a bot for Duel, a deterministic one-on-one fighting game: two robots on a line of tiles,
          and every turn both bots choose an action at the same time. Write it in Rust, C++ or Python; it runs as WebAssembly.
        </p>
        <p className="text-lg text-ink-2">
          Upload it and it plays ranked series against every other team's bot on its own, up or down the ladder. The contest ends with a
          tournament.
        </p>
        <div className="mt-1 flex flex-wrap gap-2">
          <Button asChild variant="primary">
            <Link to="/signup">Create account</Link>
          </Button>
          <Button asChild>
            <Link to="/signin">Sign in</Link>
          </Button>
        </div>
      </header>
      <TwoColumns>
        <QuickStart stage="signed-out" />
        <Column>
          <LadderTop />
          <TournamentNow />
        </Column>
      </TwoColumns>
    </Page>
  );
}

function NoTeam({ name }: { name: string }) {
  return (
    <Page title={TITLE} description={`Signed in as ${name}.`}>
      <Notice
        title="You are not in a team yet"
        action={
          <Button asChild variant="primary" size="sm">
            <Link to="/team">Create or join a team</Link>
          </Button>
        }
      >
        A team uploads versions and plays on the ladder. Create one, or join one with the code a member shares from their Team page.
      </Notice>
      <TwoColumns>
        <QuickStart stage="no-team" />
        <Column>
          <LadderTop />
          <TournamentNow />
        </Column>
      </TwoColumns>
    </Page>
  );
}

function OrganiserNoTeam({ name }: { name: string }) {
  return (
    <Page title={TITLE} description={name ? `Signed in as ${name}, an organiser.` : "Signed in with the organisers' token."}>
      <TwoColumns>
        <Column>
          <Organising />
          <TournamentNow />
        </Column>
        <LadderTop />
      </TwoColumns>
    </Page>
  );
}

function TeamDashboard({ team, organiser }: { team: TeamRef; organiser: boolean }) {
  const hasTournament = currentTournament(useTournaments().data) !== null;
  return (
    <Page
      title={TITLE}
      description={
        <>
          Team <TextLink to="/team">{team.name}</TextLink>
        </>
      }
    >
      <Attention />
      <Standing teamId={team.id} />
      <div className={cn("grid items-start gap-6", hasTournament && "lg:grid-cols-[minmax(0,1fr)_24rem]")}>
        <RecentSeries teamId={team.id} />
        <TournamentNow teamId={team.id} />
      </div>
      {organiser && <Organising />}
    </Page>
  );
}

export function Component() {
  const { session, loading, error, refresh } = useSession();
  if (loading) {
    return (
      <Page title={TITLE}>
        <div role="status" aria-label="Loading" className="flex flex-col gap-3">
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-48 w-full" />
        </div>
      </Page>
    );
  }
  if (error) {
    return (
      <Page title={TITLE}>
        <ErrorNotice error={error} retry={() => void refresh()} title="Could not check who is signed in" />
      </Page>
    );
  }
  if (session.via === "none") return <SignedOut />;
  if (session.team) return <TeamDashboard team={session.team} organiser={session.isAdmin} />;
  if (session.isAdmin) return <OrganiserNoTeam name={session.user ? displayName(session) : ""} />;
  return <NoTeam name={displayName(session)} />;
}
