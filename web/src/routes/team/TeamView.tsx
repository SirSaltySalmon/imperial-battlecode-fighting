// In a team: what to do next, who is in it, how others get in, and, apart from the rest, leaving.

import { Link } from "react-router";
import type { Member, TeamRef, User } from "@/lib/api";
import { useServerConfig, useTeamInfo } from "@/lib/queries";
import { Button, Mono, Notice, Page, Panel, Table, TD, TH, TR, Tag } from "@/ui";
import { JoinCodePanel, TokenPanel } from "./Access";
import { LeaveTeam } from "./LeaveTeam";
import { sortMembers } from "./logic";

/** How the person got into a team on this visit, and which team. */
export interface Arrival {
  kind: "created" | "joined";
  teamId: string;
}

export function TeamView({ team, user, arrival }: { team: TeamRef; user: User | null; arrival: Arrival | null }) {
  const members = team.members ?? null;
  // The team size limit, once the config has loaded.
  const max = useServerConfig().data?.team_max;
  return (
    <Page
      title={team.name}
      crumbs={[{ label: "Team" }]}
      meta={members && <Tag>{max ? `${members.length} of ${max} members` : `${members.length} ${members.length === 1 ? "member" : "members"}`}</Tag>}
      actions={
        <Button asChild>
          <Link to={`/teams/${encodeURIComponent(team.id)}`}>Public profile</Link>
        </Button>
      }
    >
      <NextStep team={team.name} arrival={arrival?.teamId === team.id ? arrival.kind : null} />
      {!user && (
        <Notice title="Signed in with the team's token">
          A token is not a member, so the members are not listed and nobody can leave from this tab. Sign in with an
          account to see them.
        </Notice>
      )}
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
        {members && <Members members={members} me={user?.id ?? null} max={max} />}
        <div className="flex min-w-0 flex-col gap-6">
          <JoinCodePanel code={team.join_code ?? null} full={members !== null && max !== undefined && members.length >= max} />
          <TokenPanel />
        </div>
      </div>
      {user && members && <LeaveTeam team={team.name} members={members} me={user.id} />}
    </Page>
  );
}

/** Just arrived, or no live version yet: the one thing to do next is upload one. */
function NextStep({ team, arrival }: { team: string; arrival: Arrival["kind"] | null }) {
  const info = useTeamInfo();
  const noLive = info.data !== undefined && info.data.live_submission === null;
  if (!arrival && !noLive) return null;
  const title = arrival === "created" ? `You created ${team}` : arrival === "joined" ? `You joined ${team}` : "No live version yet";
  const tone = arrival ? "ok" : "warn";
  const upload = (
    <Button asChild variant="primary" size="sm">
      <Link to="/submissions">Upload version</Link>
    </Button>
  );
  return (
    <Notice tone={tone} title={title} action={noLive ? upload : undefined}>
      {noLive ? (
        <>
          The team plays no ranked games until it has a version that validates. Upload one here or with <Mono>ibc submit</Mono>.
        </>
      ) : (
        "The team already has a live version, so it is playing ranked games."
      )}
      {arrival === "created" && " Send the join code below to your teammates."}
    </Notice>
  );
}

function Members({ members, me, max }: { members: Member[]; me: string | null; max: number | undefined }) {
  const free = max === undefined ? null : max - members.length;
  return (
    <Panel
      flush
      title="Members"
      description={free === null ? undefined : free > 0 ? `${free} ${free === 1 ? "place" : "places"} free` : "The team is full"}
    >
      <Table label="Members">
        <thead>
          <tr>
            <TH>Name</TH>
            <TH align="right">Role</TH>
          </tr>
        </thead>
        <tbody>
          {sortMembers(members, me).map((m) => (
            <TR key={m.user_id} current={m.user_id === me}>
              <TD className="max-w-0 w-full">
                <span className="flex min-w-0 items-center gap-1.5">
                  <span className="truncate" title={m.display_name}>
                    {m.display_name}
                  </span>
                  {m.user_id === me && <span className="shrink-0 text-xs text-ink-3">you</span>}
                </span>
              </TD>
              <TD align="right">{m.role === "owner" ? <Tag>Owner</Tag> : <span className="text-ink-3">Member</span>}</TD>
            </TR>
          ))}
        </tbody>
      </Table>
    </Panel>
  );
}
