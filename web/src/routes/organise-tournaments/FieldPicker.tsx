// Who enters: every team, the top N of the ladder, or teams picked from the ladder.

import type { UseQueryResult } from "@tanstack/react-query";
import { useId } from "react";
import type { LadderRow } from "@/lib/api";
import { ratingText } from "@/lib/format";
import { ErrorNotice, Input, SkeletonRows } from "@/ui";

export interface FieldChoice {
  kind: "all" | "top" | "list";
  /** The N of "top N", as typed. */
  n: string;
  /** Team ids picked for "list". */
  teams: ReadonlySet<string>;
}

const radio = "mt-0.5 size-4 shrink-0 accent-accent";

export function FieldPicker({
  value,
  onChange,
  ladder,
  error,
}: {
  value: FieldChoice;
  onChange: (v: FieldChoice) => void;
  ladder: UseQueryResult<LadderRow[]>;
  error?: string;
}) {
  const group = `${useId()}-field`;
  const set = (patch: Partial<FieldChoice>) => onChange({ ...value, ...patch });
  const toggle = (id: string) => {
    const teams = new Set(value.teams);
    if (teams.has(id)) teams.delete(id);
    else teams.add(id);
    set({ teams });
  };
  return (
    <fieldset className="flex flex-col gap-1.5">
      <legend className="mb-1.5 text-sm font-medium text-ink">Field</legend>
      <label className="flex items-start gap-2 text-base text-ink">
        <input type="radio" name={group} className={radio} checked={value.kind === "all"} onChange={() => set({ kind: "all" })} />
        Every team with a valid live version
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex items-start gap-2 text-base text-ink">
          <input type="radio" name={group} className={radio} checked={value.kind === "top"} onChange={() => set({ kind: "top" })} />
          The top
        </label>
        <Input
          aria-label="How many teams from the top of the ladder"
          inputMode="numeric"
          className="w-16"
          value={value.n}
          onFocus={() => set({ kind: "top" })}
          onChange={(e) => set({ kind: "top", n: e.target.value })}
        />
        <span className="text-base text-ink">of the ladder</span>
      </div>
      <label className="flex items-start gap-2 text-base text-ink">
        <input type="radio" name={group} className={radio} checked={value.kind === "list"} onChange={() => set({ kind: "list" })} />
        Teams I choose
      </label>
      {value.kind === "list" && (
        <div className="mt-1 ml-6 max-h-64 overflow-y-auto rounded-sm border border-line">
          {ladder.isPending ? (
            <SkeletonRows rows={4} />
          ) : ladder.isError ? (
            <ErrorNotice error={ladder.error} retry={() => void ladder.refetch()} title="The ladder did not load" className="m-2" />
          ) : ladder.data.length === 0 ? (
            <p className="px-3 py-2 text-sm text-ink-3">No team is on the ladder yet.</p>
          ) : (
            <ul aria-label="Teams on the ladder">
              {ladder.data.map((row) => (
                <li key={row.team_id} className="border-b border-line last:border-b-0">
                  <label className="flex h-9 items-center gap-2 px-3 text-sm text-ink hover:bg-wash">
                    <input type="checkbox" aria-label={row.team_name} className="size-4 shrink-0 accent-accent" checked={value.teams.has(row.team_id)} onChange={() => toggle(row.team_id)} />
                    <span className="nums w-6 text-right text-ink-3">{row.rank}</span>
                    <span className="min-w-0 flex-1 truncate" title={row.team_name}>
                      {row.team_name}
                    </span>
                    <span className="nums text-ink-2">{ratingText(row)}</span>
                  </label>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      <p className={error ? "text-sm text-bad" : "text-sm text-ink-3"} role={error ? "alert" : undefined}>
        {error ??
          (value.kind === "list"
            ? `${value.teams.size} chosen. Seeds still come from the ladder when you lock.`
            : "Teams without a valid live version when you lock are left out, with the reason.")}
      </p>
    </fieldset>
  );
}
