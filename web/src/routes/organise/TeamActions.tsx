// Acting on one team: suspend, ban, lift. The team is chosen by name or id and kept in the URL (`?team=<id>`);
// every action goes through a confirmation naming the team, and its result stays on the page with an undo.

import { useState, type FormEvent } from "react";
import { formatTime } from "@/lib/format";
import { Button, Confirm, CopyButton, ErrorNotice, Field, Input, Mono, Notice, Select, Tag, Textarea, TextLink } from "@/ui";
import { useTeamAction, type TeamAction, type TeamActionResult } from "./data";
import { activeSanction, checkReason, checkUntil, sanctionTag, undoAction } from "./logic";
import type { AdminTeam, Sanction } from "./types";

export const WHAT = {
  suspend:
    "Out of ranked pairing, scrims and new tournament series, and its uploads and other writes are refused, until the end date or until lifted. It can still read its data; series already running finish.",
  ban: "The same as a suspension, with no end date: it lasts until lifted.",
  lift: "Ends the suspension or ban now. The team is paired again from the next ranked round.",
} as const;

/** A team to act on: from the organisers' team list, or as typed when that list did not load. */
export type TeamTarget = Pick<AdminTeam, "team_id" | "name">;

interface Done {
  outcome: TeamActionResult;
  /** What puts things back as they were; null when nothing can. */
  undo: TeamAction | null;
  undone: boolean;
}

/** `sanctions` must have loaded: what is in force decides what an undo restores. */
export function TeamActions({ team, sanctions }: { team: TeamTarget; sanctions: Sanction[] }) {
  const current = activeSanction(sanctions, team.team_id);
  const act = useTeamAction();
  const [lifting, setLifting] = useState(false);
  const [done, setDone] = useState<Done | null>(null);
  const [undoError, setUndoError] = useState<unknown>(null);

  const run = async (a: TeamAction) => {
    const outcome = await act.mutateAsync(a);
    setUndoError(null);
    setDone({ outcome, undo: undoAction({ kind: outcome.kind, lifted: outcome.kind === "lift" && outcome.result.lifted }, current, team.team_id, Date.now()), undone: false });
  };

  const undo = async () => {
    if (!done?.undo) return;
    setUndoError(null);
    try {
      const outcome = await act.mutateAsync(done.undo);
      setDone({ outcome, undo: null, undone: true });
    } catch (e) {
      setUndoError(e);
    }
  };

  const tag = current ? sanctionTag(current) : null;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h3 className="max-w-full truncate text-lg font-semibold text-ink" title={team.name}>
          {team.name}
        </h3>
        {tag ? <Tag tone={tag.tone}>{tag.label}</Tag> : <Tag tone="ok">In good standing</Tag>}
        <span className="inline-flex items-center gap-0.5">
          <Mono title={team.team_id}>{team.team_id}</Mono>
          <CopyButton value={team.team_id} label="Copy team id" />
        </span>
        <TextLink to={`/teams/${encodeURIComponent(team.team_id)}`} className="text-sm">
          Profile
        </TextLink>
      </div>

      {current && (
        <div className="flex flex-wrap items-start justify-between gap-3 border-l-2 border-line-strong pl-3">
          <p className="min-w-0 flex-1 basis-64 text-base text-ink-2">
            {current.kind === "banned" ? "Banned" : "Suspended"} since {formatTime(current.since)}
            {current.until ? `, until ${formatTime(current.until)}` : ", until lifted"}. Reason: <span className="text-ink">{current.reason}</span>
          </p>
          <Button onClick={() => setLifting(true)}>Lift sanction</Button>
        </div>
      )}

      {done && <DoneNotice done={done} busy={act.isPending} onUndo={() => void undo()} />}
      {undoError !== null && <ErrorNotice error={undoError} title="The undo did not go through" />}

      <SanctionForm team={team} current={current} onApply={run} />
      <Confirm
        open={lifting}
        onOpenChange={setLifting}
        title={`Lift the sanction on ${team.name}?`}
        description={WHAT.lift}
        confirmLabel="Lift sanction"
        variant="primary"
        onConfirm={() => run({ kind: "lift", team: team.team_id })}
      />
    </div>
  );
}

/** Suspend or ban: the reason the team will read, an end date for a suspension, then a confirmation. */
function SanctionForm({ team, current, onApply }: { team: TeamTarget; current: Sanction | null; onApply: (a: TeamAction) => Promise<void> }) {
  const [kind, setKind] = useState<"suspend" | "ban">("suspend");
  const [reason, setReason] = useState("");
  const [until, setUntil] = useState("");
  const [errors, setErrors] = useState<{ reason?: string; until?: string }>({});
  const [confirming, setConfirming] = useState(false);
  const verb = kind === "suspend" ? "Suspend" : "Ban";

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const next = { reason: checkReason(reason) ?? undefined, until: kind === "suspend" ? (checkUntil(until) ?? undefined) : undefined };
    setErrors(next);
    if (!next.reason && !next.until) setConfirming(true);
  };

  const apply = async () => {
    await onApply(kind === "suspend" ? { kind, team: team.team_id, reason, until } : { kind, team: team.team_id, reason });
    setReason("");
    setUntil("");
  };

  return (
    <form onSubmit={submit} className="flex max-w-form flex-col gap-4" noValidate>
      <Field label="Action" hint={WHAT[kind]}>
        {(c) => (
          <Select {...c} value={kind} onChange={(e) => setKind(e.target.value as "suspend" | "ban")}>
            <option value="suspend">Suspend</option>
            <option value="ban">Ban</option>
          </Select>
        )}
      </Field>
      <Field label="Reason" hint="The team sees it in every refusal. Up to 500 characters." error={errors.reason}>
        {(c) => <Textarea {...c} value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} />}
      </Field>
      {kind === "suspend" && (
        <Field label="Until" optional hint="7d, 12h, 30m, or a UTC date such as 2026-12-01T18:00:00Z. Empty: until lifted." error={errors.until}>
          {(c) => <Input {...c} value={until} placeholder="2h" spellCheck={false} onChange={(e) => setUntil(e.target.value)} />}
        </Field>
      )}
      <div>
        <Button type="submit" variant="primary">
          {verb} team
        </Button>
      </div>
      <Confirm
        open={confirming}
        onOpenChange={setConfirming}
        title={`${verb} ${team.name}?`}
        description={
          <>
            {WHAT[kind]} {current && `It replaces the current ${current.kind === "banned" ? "ban" : "suspension"}.`}
          </>
        }
        confirmLabel={`${verb} team`}
        onConfirm={apply}
      />
    </form>
  );
}

function DoneNotice({ done, busy, onUndo }: { done: Done; busy: boolean; onUndo: () => void }) {
  const o = done.outcome;
  const text =
    o.kind === "lift"
      ? o.result.lifted
        ? `Lifted the sanction on ${o.result.name}.`
        : `${o.result.name} had no sanction to lift.`
      : `${o.kind === "ban" ? "Banned" : "Suspended"} ${o.result.name}${o.result.until ? ` until ${formatTime(o.result.until)}` : o.kind === "suspend" ? " until lifted" : ""}.`;
  return (
    <Notice
      tone="ok"
      title={done.undone ? `Undone. ${text}` : text}
      action={
        done.undo && (
          <Button size="sm" loading={busy} onClick={onUndo}>
            Undo
          </Button>
        )
      }
    >
      {o.kind !== "lift" && <>Reason: {o.result.reason}</>}
    </Notice>
  );
}
