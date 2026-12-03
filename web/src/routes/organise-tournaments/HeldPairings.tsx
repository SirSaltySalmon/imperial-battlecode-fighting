// The live rounds of a running tournament: each held pairing in the order it can be played, with its one
// action. No sealed result is ever on this page: the tournament view does not carry one.

import { Eye, ListPlus } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import type { Pairing, Tournament } from "@/lib/api";
import { useApi } from "@/lib/app-context";
import { cn } from "@/lib/cn";
import { decidedText } from "@/lib/format";
import { Button, Confirm, Notice, Panel, Spinner, TD, TH, TR, Table, Tag } from "@/ui";
import { heldInPlayOrder, isAlreadyRevealed, pairingAction, refusalText, wonText, type PlacedPairing } from "./logic";
import { useTournamentWrite } from "./queries";

export function HeldPairings({ t }: { t: Tournament }) {
  const api = useApi();
  const held = heldInPlayOrder(t);
  const queue = useTournamentWrite(t.id, (idx: number) => api.queuePairing(t.id, idx));
  const [failed, setFailed] = useState<{ idx: number; text: string } | null>(null);
  const [revealing, setRevealing] = useState<PlacedPairing | null>(null);
  const reveal = useTournamentWrite(t.id, (idx: number) => api.revealPairing(t.id, idx));

  // The first row with something to do carries the page's one primary button.
  const first = held.find((p) => ["queue", "watch"].includes(pairingAction(p.pairing)))?.pairing.idx;

  const doQueue = (idx: number) => {
    setFailed(null);
    queue.mutate(idx, { onError: (e) => setFailed({ idx, text: refusalText(e) }) });
  };

  return (
    <Panel title="Live rounds" description="Held pairings in the order they can be played." flush>
      {held.length === 0 ? (
        <p className="px-4 py-3 text-base text-ink-3">No round is held: every pairing plays and is revealed by itself.</p>
      ) : (
        <Table label="Held pairings">
          <thead>
            <tr>
              <TH>Pairing</TH>
              <TH className="hidden sm:table-cell">Teams</TH>
              <TH className="hidden sm:table-cell">State</TH>
              <TH align="right" aria-label="Action" className="hidden sm:table-cell" />
            </tr>
          </thead>
          <tbody>
            {held.map((p) => {
              const action = (
                <Action
                  t={t}
                  p={p}
                  primary={p.pairing.idx === first}
                  queueing={queue.isPending && queue.variables === p.pairing.idx}
                  onQueue={() => doQueue(p.pairing.idx)}
                  onReveal={() => setRevealing(p)}
                />
              );
              return (
                <TR key={p.pairing.idx}>
                  <TD className="font-medium">
                    <span className="hidden sm:inline">{p.label}</span>
                    {/* On a phone the row stacks in this one cell, so its action stays on screen. */}
                    <div className="flex flex-col items-start gap-1.5 py-2 font-normal whitespace-normal sm:hidden">
                      <span className="flex items-center gap-2 font-medium">
                        {p.label} <StateCell p={p.pairing} />
                      </span>
                      <span className="text-ink-2">
                        <Teams p={p} />
                      </span>
                      {action}
                    </div>
                  </TD>
                  <TD className="hidden max-w-80 sm:table-cell">
                    <Teams p={p} />
                  </TD>
                  <TD className="hidden sm:table-cell">
                    <StateCell p={p.pairing} />
                  </TD>
                  <TD align="right" className="hidden sm:table-cell">
                    {action}
                  </TD>
                </TR>
              );
            })}
          </tbody>
        </Table>
      )}
      {failed && pairingAction(held.find((p) => p.pairing.idx === failed.idx)?.pairing ?? { state: "empty", decided: null }) === "queue" && (
        <div className="border-t border-line p-3">
          <Notice tone="bad" title={`${held.find((p) => p.pairing.idx === failed.idx)?.label ?? "The pairing"} was not queued`}>
            {failed.text}
          </Notice>
        </div>
      )}
      <Confirm
        open={revealing !== null}
        onOpenChange={(o) => !o && setRevealing(null)}
        title={`Reveal ${revealing?.label ?? "this pairing"} without watching?`}
        description="Its result and games become public at once, and the winner takes their seat in the next round. Nobody will have seen it on the stream first."
        confirmLabel="Reveal result"
        variant="primary"
        onConfirm={async () => {
          if (!revealing) return;
          await reveal.mutateAsync(revealing.pairing.idx).catch((e: unknown) => {
            if (isAlreadyRevealed(e)) return;
            throw new Error(refusalText(e));
          });
        }}
      />
    </Panel>
  );
}

function Seat({ name, seed, waitingFor, bye }: { name: string | null; seed: number | null; waitingFor: string | null; bye: boolean }) {
  if (name === null && bye) return <span className="text-ink-3">Bye</span>;
  if (name === null) {
    return <span className="hatch rounded-sm px-1.5 whitespace-nowrap text-ink-3">{waitingFor ? `waiting for the ${waitingFor.toLowerCase()}` : "to be decided"}</span>;
  }
  return (
    <span className="inline-flex min-w-0 items-baseline gap-1.5">
      {seed !== null && <span className="nums text-xs text-ink-3">{seed}</span>}
      <span className="truncate" title={name}>
        {name}
      </span>
    </span>
  );
}

function Teams({ p }: { p: PlacedPairing }) {
  const q = p.pairing;
  const winner = q.state === "done" || q.state === "bye" ? q.winner : null;
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-x-2">
      <span className={cn("min-w-0", winner && winner === q.a && "font-semibold")}>
        <Seat name={q.a_name} seed={q.seed_a} waitingFor={p.waitingFor} bye={q.state === "bye"} />
      </span>
      <span className="text-ink-3">v</span>
      <span className={cn("min-w-0", winner && winner === q.b && "font-semibold")}>
        <Seat name={q.b_name} seed={q.seed_b} waitingFor={p.waitingFor} bye={q.state === "bye"} />
      </span>
    </span>
  );
}

function StateCell({ p }: { p: Pairing }) {
  switch (pairingAction(p)) {
    case "queue":
      return <Tag tone="accent">Ready</Tag>;
    case "playing":
      return (
        <Tag icon={<Spinner className="size-3" />} tone="neutral">
          Playing…
        </Tag>
      );
    case "watch":
      return <Tag tone="warn">Sealed</Tag>;
    case "result":
      return <ResultText p={p} />;
    default:
      return <span className="text-ink-3">{p.state === "empty" ? "Not needed" : p.state === "bye" ? "Bye" : "Waiting"}</span>;
  }
}

function ResultText({ p }: { p: Pairing }) {
  const name = p.winner === p.a ? p.a_name : p.winner === p.b ? p.b_name : null;
  const games = wonText(p);
  return (
    <span className="text-ink-2">
      {name ? (
        <>
          <span className="font-medium text-ink">{name}</span> won {games}
        </>
      ) : (
        "Revealed"
      )}
      {p.decided_by && p.decided_by !== "games" && <span className="text-ink-3"> on {decidedText(p)}</span>}
    </span>
  );
}

function Action({
  t,
  p,
  primary,
  queueing,
  onQueue,
  onReveal,
}: {
  t: Tournament;
  p: PlacedPairing;
  primary: boolean;
  queueing: boolean;
  onQueue: () => void;
  onReveal: () => void;
}) {
  const action = pairingAction(p.pairing);
  if (action === "queue") {
    return (
      <Button size="sm" variant={primary ? "primary" : "secondary"} loading={queueing} icon={<ListPlus aria-hidden size={16} strokeWidth={1.5} />} onClick={onQueue}>
        Queue games
      </Button>
    );
  }
  if (action === "watch") {
    return (
      <span className="inline-flex items-center gap-1">
        <Button size="sm" variant="ghost" onClick={onReveal}>
          Reveal without watching
        </Button>
        <Button size="sm" variant={primary ? "primary" : "secondary"} asChild>
          <Link to={`/organise/tournaments/${encodeURIComponent(t.id)}/watch/${p.pairing.idx}`}>
            <Eye aria-hidden size={16} strokeWidth={1.5} />
            Watch
          </Link>
        </Button>
      </span>
    );
  }
  return null;
}
