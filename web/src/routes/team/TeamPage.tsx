// `/team`: one of two pages. Without a team, how to get into one; in a team, who is in it and how others get
// in. A session with no user (an organiser's or a team's token) gets what applies to it.

import { KeyRound } from "lucide-react";
import { useState } from "react";
import { RequireSignIn } from "@/app/guards";
import { useSession } from "@/lib/app-context";
import { EmptyState, Page } from "@/ui";
import { GetIntoTeam } from "./GetIntoTeam";
import { TeamView, type Arrival } from "./TeamView";

export function Component() {
  return (
    <RequireSignIn title="Team" why="Your team is who you upload versions and play matches with.">
      <TeamRoute />
    </RequireSignIn>
  );
}

function TeamRoute() {
  const { session } = useSession();
  // How this person got into the team on this visit, for the next-step notice. Lives here because the page
  // swaps from one view to the other when the session refreshes.
  const [arrival, setArrival] = useState<Arrival | null>(null);

  if (session.team) return <TeamView team={session.team} user={session.user} arrival={arrival} />;
  if (!session.user) {
    return (
      <Page title="Team">
        <EmptyState icon={<KeyRound aria-hidden size={20} strokeWidth={1.5} />} title="The organisers' token belongs to no team">
          This tab is signed in with a token, not an account, so there is no team to show. Sign in with an account to
          create or join one.
        </EmptyState>
      </Page>
    );
  }
  return <GetIntoTeam onArrived={setArrival} />;
}
