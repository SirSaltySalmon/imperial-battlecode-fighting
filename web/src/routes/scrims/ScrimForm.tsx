// Request a scrim: the opponent, how many games, which side, and which of your versions plays. A rematch
// (from a row of the list below) also pins the opponent to the version it played in that series.

import { useRef, useState, type FormEvent } from "react";
import type { ScrimRequest } from "@/lib/api";
import { shortId } from "@/lib/format";
import { useLadder, useServerConfig, useTeamInfo } from "@/lib/queries";
import { Button, Field, Input, Mono, Notice, Select, TextLink } from "@/ui";
import { useVersions } from "../submissions/data";
import { newestFirst, versionState } from "../submissions/model";
import { useRequestScrim } from "./data";
import { OpponentPicker, type Picked } from "./OpponentPicker";
import { CliAside, RefusalNotice, VersionSelect } from "./ScrimParts";

export interface Rematch {
  opponent: Picked;
  seriesId: string;
}

const SIDES = [
  { value: "alternate", label: "Alternate" },
  { value: "a", label: "Always A" },
  { value: "b", label: "Always B" },
] as const;

export type Sides = (typeof SIDES)[number]["value"];

export function ScrimForm({
  teamId,
  preset,
  rematch,
  onClearRematch,
}: {
  teamId: string;
  /** The opponent to start with. */
  preset: Picked | null;
  rematch: Rematch | null;
  onClearRematch: () => void;
}) {
  const config = useServerConfig().data;
  const ladder = useLadder();
  const team = useTeamInfo();
  const versions = useVersions();
  const request = useRequestScrim(teamId);
  const opponentRef = useRef<HTMLDivElement>(null);

  // `GET team` says which version is live; the version list says so too, and may answer first.
  const ownLive = team.data?.live_submission ?? versions.data?.find((v) => v.live)?.submission_id ?? null;
  const ready = !versions.isPending && !(team.isPending && ownLive === null);
  const playable = newestFirst(versions.data ?? []).filter((v) => !v.live && versionState(v).word === "Valid");

  const [picked, setOpponent] = useState<Picked | null>(preset);
  // A team given by id alone (`?opponent=<id>`) takes its name from the ladder.
  const opponent = picked && { id: picked.id, name: ladder.data?.find((r) => r.team_id === picked.id)?.team_name ?? picked.name };
  const [opponentError, setOpponentError] = useState<string | null>(null);
  const [chosenGames, setGames] = useState(3);
  const max = config?.max_scrim_games;
  const games = max ? Math.min(chosenGames, max) : chosenGames;
  const [sides, setSides] = useState<Sides>("alternate");
  // "" is the live version, the server's default.
  const [mine, setMine] = useState("");
  const [sent, setSent] = useState<{ opponent: string; games: number; ownVersion: boolean } | null>(null);
  const mineOrNewest = mine || (ownLive === null ? (playable[0]?.submission_id ?? "") : "");
  const isRematch = rematch !== null && opponent?.id === rematch.opponent.id;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!opponent) {
      setOpponentError("Pick a team from the list.");
      opponentRef.current?.querySelector("input")?.focus();
      return;
    }
    const req: ScrimRequest = { opponent_team_id: opponent.id, games, sides };
    if (mineOrNewest) req.my_submission_id = mineOrNewest;
    if (isRematch) req.against_series_id = rematch.seriesId;
    setSent({ opponent: opponent.name, games, ownVersion: req.my_submission_id !== undefined });
    request.mutate(req);
  };

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,28rem)_minmax(0,1fr)]">
      <form onSubmit={submit} className="flex max-w-form flex-col gap-4" noValidate>
        <div ref={opponentRef}>
          <Field
            label="Opponent"
            hint={ladder.isError ? undefined : "Teams on the ladder: every one has a live version."}
            error={ladder.isError ? `Could not load the ladder: ${ladder.error.message}` : opponentError}
          >
            {(c) =>
              ladder.isPending ? (
                <Input {...c} disabled placeholder="Loading teams…" />
              ) : (
                <OpponentPicker
                  control={c}
                  teams={ladder.data ?? []}
                  ownTeamId={teamId}
                  value={opponent}
                  onChange={(t) => {
                    setOpponent(t);
                    if (t) setOpponentError(null);
                  }}
                />
              )
            }
          </Field>
        </div>
        {isRematch && (
          <Notice
            title="Rematch"
            action={
              <Button size="sm" variant="ghost" onClick={onClearRematch}>
                Play their live version
              </Button>
            }
          >
            {rematch.opponent.name} plays the version it fielded in series <Mono title={rematch.seriesId}>{shortId(rematch.seriesId)}</Mono>.
          </Notice>
        )}
        <div className="grid grid-cols-2 gap-4">
          <Field label="Games" hint={config ? `From your ${config.unranked_daily_games} a day.` : "From your daily quota."}>
            {(c) => (
              <Select {...c} value={games} disabled={!max} onChange={(e) => setGames(Number(e.currentTarget.value))}>
                {Array.from({ length: max ?? games }, (_, i) => i + 1).map((n) => (
                  <option key={n} value={n}>
                    {n} {n === 1 ? "game" : "games"}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Your side">
            {(c) => (
              <Select {...c} value={sides} onChange={(e) => setSides(e.currentTarget.value as Sides)}>
                {SIDES.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        </div>
        <VersionSelect value={mineOrNewest} onChange={setMine} ownLive={ownLive} playable={playable} disabled={!ready} />
        {request.isError && sent && (
          <RefusalNotice error={request.error} opponent={sent.opponent} ownCanPlay={ownLive !== null || sent.ownVersion} />
        )}
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" variant="primary" loading={request.isPending} disabled={!ready || !config}>
            Request scrim
          </Button>
          {request.isSuccess && sent && (
            <p role="status" className="min-w-0 text-base text-ink-2">
              {sent.games} {sent.games === 1 ? "game" : "games"} against {sent.opponent} queued.{" "}
              {request.data.series_id && <TextLink to={`/series/${encodeURIComponent(request.data.series_id)}`}>Open series</TextLink>}
            </p>
          )}
        </div>
      </form>
      <CliAside opponent={opponent?.name} games={games} sides={sides} mine={mine} rematch={isRematch ? rematch.seriesId : null} />
    </div>
  );
}
