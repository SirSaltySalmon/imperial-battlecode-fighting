// "Create a tournament": name, format, field, games per pairing and live rounds. On success the run sheet of
// the new tournament opens.

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router";
import type { TournamentField } from "@/lib/api";
import { useApi } from "@/lib/app-context";
import { checkTournamentGames, errorText } from "@/lib/format";
import { keys, useLadder } from "@/lib/queries";
import { Button, Field, Input, Notice, Select } from "@/ui";
import { FieldPicker, type FieldChoice } from "./FieldPicker";
import { LiveRoundsPicker } from "./LiveRoundsPicker";

type Format = "single" | "double";

interface Problems {
  name?: string;
  games?: string;
  field?: string;
  live?: string;
}

function toField(f: FieldChoice): TournamentField {
  if (f.kind === "top") return { kind: "top", n: Number(f.n) };
  if (f.kind === "list") return { kind: "list", team_ids: [...f.teams] };
  return { kind: "all" };
}

function check(name: string, games: string, field: FieldChoice, live: number | null): Problems {
  const p: Problems = {};
  if (name.trim() === "") p.name = "Give the tournament a name.";
  p.games = checkTournamentGames(Number(games)) ?? undefined;
  if (field.kind === "top" && !(Number.isInteger(Number(field.n)) && Number(field.n) >= 2)) p.field = "Take at least the top 2.";
  if (field.kind === "list" && field.teams.size < 2) p.field = "Choose at least two teams.";
  if (live === null) p.live = "Choose how many rounds to hold.";
  return Object.fromEntries(Object.entries(p).filter(([, v]) => v)) as Problems;
}

export function CreateForm({ onCancel }: { onCancel?: () => void }) {
  const api = useApi();
  const client = useQueryClient();
  const navigate = useNavigate();
  const ladder = useLadder();
  const [name, setName] = useState("");
  const [format, setFormat] = useState<Format>("single");
  const [field, setField] = useState<FieldChoice>({ kind: "all", n: "8", teams: new Set() });
  const [games, setGames] = useState("3");
  const [live, setLive] = useState<number | null>(0);
  const [problems, setProblems] = useState<Problems>({});

  const create = useMutation({
    mutationFn: () =>
      api.createTournament({ name: name.trim(), format, field: toField(field), games: Number(games), live_rounds: live ?? 0 }),
    onSuccess: (t) => {
      client.setQueryData(keys.tournament(t.id), t);
      void client.invalidateQueries({ queryKey: keys.tournaments, exact: true });
      navigate(`/organise/tournaments/${encodeURIComponent(t.id)}`);
    },
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const found = check(name, games, field, live);
    setProblems(found);
    if (Object.keys(found).length === 0) create.mutate();
  };

  const teams = field.kind === "top" ? Number(field.n) || undefined : field.kind === "list" ? field.teams.size : ladder.data?.length;

  return (
    <form onSubmit={submit} noValidate className="flex max-w-form flex-col gap-5">
      <Field label="Name" error={problems.name}>
        {(c) => <Input {...c} value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder="Live Finals" autoFocus />}
      </Field>
      <Field label="Format" hint={format === "single" ? "A team is out after one lost pairing." : "A team is out after two lost pairings; the winners' finalist can lose once and still win."}>
        {(c) => (
          <Select {...c} value={format} onChange={(e) => setFormat(e.target.value as Format)}>
            <option value="single">Single elimination</option>
            <option value="double">Double elimination</option>
          </Select>
        )}
      </Field>
      <FieldPicker value={field} onChange={setField} ladder={ladder} error={problems.field} />
      <Field label="Games per pairing" hint="An odd number, so no pairing ends level on games." error={problems.games}>
        {(c) => <Input {...c} inputMode="numeric" className="w-24" value={games} onChange={(e) => setGames(e.target.value)} />}
      </Field>
      <div className="flex flex-col gap-1.5">
        <LiveRoundsPicker format={format} value={live ?? -1} onChange={setLive} teams={teams} />
        {problems.live && <p className="text-sm text-bad">{problems.live}</p>}
      </div>
      {create.error && (
        <Notice tone="bad" title="The tournament was not created">
          {errorText(create.error)}
        </Notice>
      )}
      <div className="flex items-center gap-2">
        <Button type="submit" variant="primary" loading={create.isPending}>
          Create tournament
        </Button>
        {onCancel && (
          <Button variant="ghost" onClick={onCancel} disabled={create.isPending}>
            Cancel
          </Button>
        )}
      </div>
    </form>
  );
}
