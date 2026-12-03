// A team picked by typing part of its name: a text input with a list of the ladder teams that match, in the
// ARIA combobox pattern (arrows move, Enter picks, Escape closes). Typing a whole name also picks it.

import { useId, useState, type KeyboardEvent } from "react";
import type { LadderRow } from "@/lib/api";
import { cn } from "@/lib/cn";
import { ratingText } from "@/lib/format";
import { Input, type ControlProps } from "@/ui";
import { exactTeam, filterTeams } from "./model";

export interface Picked {
  id: string;
  name: string;
}

export function OpponentPicker({
  control,
  teams,
  ownTeamId,
  value,
  onChange,
}: {
  control: ControlProps;
  teams: readonly LadderRow[];
  ownTeamId: string | null;
  value: Picked | null;
  onChange: (team: Picked | null) => void;
}) {
  const listId = useId();
  const [text, setText] = useState(value?.name ?? "");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  // While a team is picked and its name is shown, list every team, not just that one.
  const query = value && text === value.name ? "" : text;
  const options = filterTeams(teams, query, ownTeamId);
  const shown = open && options.length > 0;

  const pick = (row: LadderRow) => {
    onChange({ id: row.team_id, name: row.team_name });
    setText(row.team_name);
    setOpen(false);
  };

  const type = (t: string) => {
    setText(t);
    setOpen(true);
    setActive(0);
    const exact = exactTeam(teams, t, ownTeamId);
    onChange(exact ? { id: exact.team_id, name: exact.team_name } : null);
  };

  const keys = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!open) return setOpen(true);
      const step = e.key === "ArrowDown" ? 1 : -1;
      setActive((a) => (options.length === 0 ? 0 : (a + step + options.length) % options.length));
    } else if (e.key === "Enter" && shown) {
      e.preventDefault();
      const row = options[Math.min(active, options.length - 1)];
      if (row) pick(row);
    } else if (e.key === "Escape" && open) {
      e.preventDefault();
      setOpen(false);
    }
  };

  return (
    <div className="relative">
      <Input
        {...control}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={shown}
        aria-controls={listId}
        aria-activedescendant={shown ? `${listId}-${active}` : undefined}
        autoComplete="off"
        spellCheck={false}
        placeholder="Type a team's name"
        value={text}
        onChange={(e) => type(e.currentTarget.value)}
        onFocus={() => setOpen(true)}
        onClick={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={keys}
      />
      <ul
        id={listId}
        role="listbox"
        aria-label="Teams"
        hidden={!shown}
        className="absolute inset-x-0 top-full z-40 mt-1 max-h-72 overflow-y-auto rounded-lg border border-line bg-raised py-1 shadow-overlay"
      >
        {options.map((row, i) => (
          <li
            key={row.team_id}
            id={`${listId}-${i}`}
            role="option"
            aria-selected={value?.id === row.team_id}
            // Picking happens before the input's blur closes the list.
            onMouseDown={(e) => {
              e.preventDefault();
              pick(row);
            }}
            onMouseMove={() => setActive(i)}
            className={cn("flex h-8 cursor-pointer items-center gap-3 px-2.5 text-base", i === active ? "bg-accent-soft text-ink" : "text-ink-2")}
          >
            <span className="min-w-0 flex-1 truncate" title={row.team_name}>
              {row.team_name}
            </span>
            <span className="nums shrink-0 text-sm text-ink-3">
              #{row.rank} · {ratingText(row)}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
