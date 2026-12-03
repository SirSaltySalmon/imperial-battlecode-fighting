// Pieces of the scrim form: which of your versions plays, why a request was refused, and the CLI command
// that does the same.

import { Link } from "react-router";
import { formatAgo, shortId } from "@/lib/format";
import { Button, CodeBlock, Field, Notice, Select } from "@/ui";
import type { Version } from "../submissions/model";
import { refusal } from "./model";

export function VersionSelect({
  value,
  onChange,
  ownLive,
  playable,
  disabled,
}: {
  value: string;
  onChange: (id: string) => void;
  ownLive: string | null;
  /** Valid versions that are not live, newest first. */
  playable: readonly Version[];
  disabled: boolean;
}) {
  return (
    <Field label="Your version" hint="Any version that validated, live or not.">
      {(c) => (
        <Select {...c} value={value} onChange={(e) => onChange(e.currentTarget.value)} disabled={disabled}>
          {ownLive !== null && <option value="">Live version ({shortId(ownLive)})</option>}
          {ownLive === null && playable.length === 0 && <option value="">No version can play yet</option>}
          {playable.map((v) => (
            <option key={v.submission_id} value={v.submission_id}>
              {shortId(v.submission_id)} · {formatAgo(v.created_at)}
              {v.note ? ` · ${v.note}` : ""}
            </option>
          ))}
        </Select>
      )}
    </Field>
  );
}

/** `ownCanPlay`: the request named one of your versions, or your team has a live one, so a missing live
 * version is the opponent's. */
export function RefusalNotice({ error, opponent, ownCanPlay }: { error: unknown; opponent: string; ownCanPlay: boolean }) {
  const r = refusal(error, opponent, ownCanPlay);
  return (
    <Notice
      tone="bad"
      title={r.title}
      action={
        r.link && (
          <Button asChild size="sm">
            <Link to={r.link.to}>{r.link.label}</Link>
          </Button>
        )
      }
    >
      {r.detail}
    </Notice>
  );
}

/** The `ibc scrim` command for what the form holds. The CLI has no sides option: it always alternates. */
export function CliAside({
  opponent,
  games,
  sides,
  mine,
  rematch,
}: {
  opponent: string | undefined;
  games: number;
  sides: string;
  mine: string;
  rematch: string | null;
}) {
  const parts = [`ibc scrim ${shellWord(opponent)}`, `--games ${games}`];
  if (mine) parts.push(`--me ${mine}`);
  if (rematch) parts.push(`--rematch ${rematch}`);
  return (
    <aside className="flex min-w-0 flex-col gap-2 text-sm text-ink-3 lg:border-l lg:border-line lg:pl-6">
      <p>A scrim does not change ratings. Without a rematch the opponent plays its current live version.</p>
      <CodeBlock>{parts.join(" ")}</CodeBlock>
      {sides !== "alternate" && <p>The CLI always alternates sides; only this form can fix one.</p>}
    </aside>
  );
}

/** A team name as one shell word. */
function shellWord(name: string | undefined): string {
  if (!name) return "OPPONENT";
  return /^[A-Za-z0-9_.-]+$/.test(name) ? name : `'${name.replace(/'/g, "'\\''")}'`;
}
