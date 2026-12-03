// The top of the run sheet: where the tournament is (draft, locked, running, finished) and the one thing to
// do now.

import { Check } from "lucide-react";
import { useState } from "react";
import type { Tournament } from "@/lib/api";
import { useApi } from "@/lib/app-context";
import { useTournaments } from "@/lib/queries";
import { cn } from "@/lib/cn";
import { formatTime } from "@/lib/format";
import { Button, Confirm, Notice } from "@/ui";
import { STEPS, heldInPlayOrder, pairingAction, rankedPaused, refusalText } from "./logic";
import { useTournamentWrite } from "./queries";

function StepLine({ status }: { status: Tournament["status"] }) {
  const current = STEPS.findIndex((s) => s.step === status);
  return (
    <ol aria-label="Steps" className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
      {STEPS.map((s, i) => (
        <li key={s.step} className="flex items-center gap-2" aria-current={i === current ? "step" : undefined}>
          {i > 0 && <span aria-hidden className={cn("h-px w-6", i <= current ? "bg-ink-3" : "bg-line")} />}
          <span
            className={cn(
              "inline-flex items-center gap-1.5",
              i < current && "text-ink-2",
              i === current && "font-medium text-ink",
              i > current && "text-ink-3",
            )}
          >
            {i < current ? (
              <Check aria-hidden size={14} strokeWidth={2} className="text-ok" />
            ) : (
              <span aria-hidden className={cn("size-2 rounded-full", i === current ? "bg-accent-text" : "border border-line-strong")} />
            )}
            {s.label}
            {i < current && <span className="sr-only">(done)</span>}
          </span>
        </li>
      ))}
    </ol>
  );
}

/** What to do now, in a sentence, and the button that does it. */
export function NextStep({ t }: { t: Tournament }) {
  return (
    <section aria-label="Next step" className="flex flex-col gap-3 rounded-md border border-line bg-surface p-4">
      <StepLine status={t.status} />
      <div className="border-t border-line pt-3">
        <StepBody t={t} />
      </div>
    </section>
  );
}

function StepBody({ t }: { t: Tournament }) {
  const api = useApi();
  const [asking, setAsking] = useState<"lock" | "start" | null>(null);
  const list = useTournaments();
  const act = useTournamentWrite(t.id, (action: "lock" | "start" | "resume-ranked") => api.tournamentAction(t.id, action));
  const error = act.error && (
    <Notice tone="bad" title="That did not go through">
      {refusalText(act.error)}
    </Notice>
  );

  if (t.status === "draft" || t.status === "locked") {
    const lock = t.status === "draft";
    return (
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
          <p className="min-w-0 flex-1 basis-64 text-base text-ink-2">
            {lock
              ? "Lock the entrants at the submission deadline: seeds are fixed from the ladder and each team's live version at that moment is the one that plays."
              : `${t.entrants.length} teams are seeded. Start draws the bracket and the first round begins at once.`}
          </p>
          <Button variant="primary" onClick={() => setAsking(lock ? "lock" : "start")}>
            {lock ? "Lock entrants" : "Start"}
          </Button>
        </div>
        <Confirm
          open={asking === "lock"}
          onOpenChange={(o) => setAsking(o ? "lock" : null)}
          title="Lock the entrants?"
          description="Seeds are fixed from the ladder as it stands, each entrant's live version is locked in, and ranked play pauses for every team. This cannot be undone."
          confirmLabel="Lock entrants"
          variant="primary"
          onConfirm={() => act.mutateAsync("lock").then(() => undefined, rethrowAsSentence)}
        />
        <Confirm
          open={asking === "start"}
          onOpenChange={(o) => setAsking(o ? "start" : null)}
          title="Start the tournament?"
          description="The bracket is drawn from the seeds and the first round's games are queued. Live rounds can no longer be changed."
          confirmLabel="Start"
          variant="primary"
          onConfirm={() => act.mutateAsync("start").then(() => undefined, rethrowAsSentence)}
        />
      </div>
    );
  }

  if (t.status === "running") return <RunningSummary t={t} />;

  // The pause is server-wide: while another tournament is locked or running, it is that one's to lift.
  const others = list.data?.tournaments.some((o) => o.id !== t.id && (o.status === "locked" || o.status === "running"));
  const paused = rankedPaused(t.ranked_paused_until) && list.data !== undefined && !others;
  const winner = t.entrants.find((e) => e.team_id === t.winner)?.name ?? t.winner;
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <p className="min-w-0 flex-1 basis-64 text-base text-ink-2">
          {winner ? (
            <>
              Won by <span className="font-medium text-ink">{winner}</span>.{" "}
            </>
          ) : null}
          {paused
            ? `Ranked play is paused until ${formatTime(t.ranked_paused_until)}. Resume it so the ladder plays again.`
            : "Ranked play is running."}
        </p>
        {paused && (
          <Button variant="primary" loading={act.isPending} onClick={() => act.mutate("resume-ranked")}>
            Resume ranked play
          </Button>
        )}
      </div>
      {error}
    </div>
  );
}

/** The Confirm shows a rejection's text: turn the server's refusal into a sentence first. */
function rethrowAsSentence(e: unknown): never {
  throw new Error(refusalText(e));
}

function RunningSummary({ t }: { t: Tournament }) {
  const held = heldInPlayOrder(t);
  const count = (a: ReturnType<typeof pairingAction>) => held.filter((p) => pairingAction(p.pairing) === a).length;
  const queue = count("queue");
  const watch = count("watch");
  const playing = count("playing");
  const left = held.filter((p) => !["done", "empty", "bye"].includes(p.pairing.state)).length;
  const parts = [
    queue && `${queue} to queue`,
    playing && `${playing} playing`,
    watch && `${watch} to watch and reveal`,
  ].filter(Boolean);
  let text: string;
  if (held.length === 0) text = "Every round plays by itself. The champion is public as soon as the final is decided.";
  else if (parts.length > 0) text = `Live rounds: ${parts.join(", ")}. Work down the list below.`;
  else if (left > 0) text = "The rounds before the live rounds are still playing. Held pairings appear below as their teams are known.";
  else text = "Every held pairing is revealed.";
  return <p className="text-base text-ink-2">{text}</p>;
}
