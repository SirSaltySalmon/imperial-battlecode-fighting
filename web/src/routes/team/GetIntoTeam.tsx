// Signed in, in no team: create one, or join one with a code. Two equal forms, side by side from `md` up.

import { useMutation } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import type { TeamRef } from "@/lib/api";
import { useApi, useSession } from "@/lib/app-context";
import { Button, Field, Input, Page, Panel } from "@/ui";
import { createErrorText, joinErrorText, normaliseJoinCode, TEAM_MAX, TEAMS_PER_ACCOUNT, teamNameProblem } from "./logic";
import type { Arrival } from "./TeamView";

export function GetIntoTeam({ onArrived }: { onArrived: (a: Arrival) => void }) {
  return (
    <Page title="Team" description="You are not in a team yet. Start one, or join the team a teammate already made.">
      <div className="grid grid-cols-1 items-start gap-6 md:grid-cols-2">
        <CreateTeam onCreated={(teamId) => onArrived({ kind: "created", teamId })} />
        <JoinTeam onJoined={(teamId) => onArrived({ kind: "joined", teamId })} />
      </div>
    </Page>
  );
}

function CreateTeam({ onCreated }: { onCreated: (teamId: string) => void }) {
  const api = useApi();
  const { refresh } = useSession();
  const [name, setName] = useState("");
  const [tried, setTried] = useState(false);
  const create = useMutation({
    mutationFn: (n: string) => api.createTeam(n),
    onSuccess: async (r) => {
      onCreated(r.team.id);
      await refresh();
    },
  });
  const local = teamNameProblem(name);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (local === null) create.mutate(name);
  };
  const error = tried && local !== null ? local : create.error ? createErrorText(create.error, create.variables ?? name) : undefined;
  return (
    <Panel title="Create a team" description="You become its owner and get a join code to send to the others.">
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        <Field label="Team name" hint="1 to 40 characters: letters, digits, _ . and -. Shown on the ladder." error={error}>
          {(c) => (
            <Input
              {...c}
              name="name"
              autoComplete="off"
              spellCheck={false}
              maxLength={40}
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                create.reset();
              }}
            />
          )}
        </Field>
        <p className="text-sm text-ink-3">An account can create {TEAMS_PER_ACCOUNT} teams in all, so pick the name with your teammates first.</p>
        <div>
          <Button type="submit" loading={create.isPending}>
            Create team
          </Button>
        </div>
      </form>
    </Panel>
  );
}

function JoinTeam({ onJoined }: { onJoined: (teamId: string) => void }) {
  const api = useApi();
  const { refresh } = useSession();
  const [code, setCode] = useState("");
  const [tried, setTried] = useState(false);
  const join = useMutation({
    mutationFn: (c: string) => api.request<{ team: TeamRef }>("POST", "teams/join", { json: { join_code: c } }),
    onSuccess: async (r) => {
      onJoined(r.team.id);
      await refresh();
    },
  });
  const normal = normaliseJoinCode(code);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (normal !== "") join.mutate(normal);
  };
  const error = tried && normal === "" ? "Paste the join code your teammate sent." : join.error ? joinErrorText(join.error) : undefined;
  return (
    <Panel title="Join a team" description="A member of the team finds its join code on their team page.">
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        <Field label="Join code" hint={`The 10-character code a teammate sent. A team holds ${TEAM_MAX} members at most.`} error={error}>
          {(c) => (
            <Input
              {...c}
              name="join_code"
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              className="font-mono"
              value={code}
              onChange={(e) => {
                setCode(e.target.value);
                join.reset();
              }}
            />
          )}
        </Field>
        <div>
          <Button type="submit" loading={join.isPending}>
            Join team
          </Button>
        </div>
      </form>
    </Panel>
  );
}
