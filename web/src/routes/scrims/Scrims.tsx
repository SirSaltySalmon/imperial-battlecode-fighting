// `/scrims`: play an unranked series against another team. The request form first, then the team's recent
// scrims. The opponent to start with is in the URL (`?opponent=<team id>`, as a team's profile links here), and
// so is a rematch (`&name=<team name>&rematch=<series>`), so Back undoes it.

import { useRef } from "react";
import { useSearchParams } from "react-router";
import { RequireTeam } from "@/app/guards";
import { useSession } from "@/lib/app-context";
import type { SeriesSummary } from "@/lib/format";
import { Page, Panel } from "@/ui";
import { opponentOf } from "./model";
import type { Picked } from "./OpponentPicker";
import { RecentScrims } from "./RecentScrims";
import { ScrimForm, type Rematch } from "./ScrimForm";

export function Component() {
  return (
    <RequireTeam title="Scrims" why="Scrims are played between teams: join or create one to request them.">
      <Scrims />
    </RequireTeam>
  );
}

function Scrims() {
  const { session } = useSession();
  const teamId = session.team!.id;
  const [params, setParams] = useSearchParams();
  const formRef = useRef<HTMLDivElement>(null);
  const preset = readOpponent(params);
  const rematch = readRematch(params, preset);

  const startRematch = (s: SeriesSummary) => {
    const other = opponentOf(s, teamId);
    setParams({ rematch: s.series_id, opponent: other.team_id, name: other.name });
    formRef.current?.scrollIntoView({ block: "start" });
  };

  return (
    <Page title="Scrims">
      <div ref={formRef} className="scroll-mt-16">
        <Panel title="Request a scrim">
          {/* A rematch, or leaving one, starts the form afresh with that opponent. */}
          <ScrimForm
            key={params.toString()}
            teamId={teamId}
            preset={preset}
            rematch={rematch}
            onClearRematch={() => preset && setParams({ opponent: preset.id, name: preset.name })}
          />
        </Panel>
      </div>
      <RecentScrims teamId={teamId} onRematch={startRematch} />
    </Page>
  );
}

function readOpponent(params: URLSearchParams): Picked | null {
  const id = params.get("opponent");
  return id ? { id, name: params.get("name") ?? id } : null;
}

function readRematch(params: URLSearchParams, opponent: Picked | null): Rematch | null {
  const seriesId = params.get("rematch");
  return seriesId && opponent ? { seriesId, opponent } : null;
}
