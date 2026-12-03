// The live show of one sealed pairing. Games play in order in the viewer's live mode; the score counts only
// games whose playback has ended on this screen; the caster moves to the next game; after the last one the
// result is revealed (at once, or by hand when "Reveal when playback ends" is off).

import { useEffect, useRef, useState } from "react";
import type { Series, Tournament } from "@/lib/api";
import { useApi } from "@/lib/app-context";
import { Button, Confirm, Notice, Switch } from "@/ui";
import { GameStatus, Revealed, Scoreboard, type FrameStatus } from "./ShowParts";
import { ViewerFrame } from "./ViewerFrame";
import { isAlreadyRevealed, nextReady, refusalText, type PlacedPairing } from "./logic";
import { useTournamentWrite } from "./queries";
import { loadAutoReveal, loadShow, saveAutoReveal, saveShow, scoreByTeam, sessionStore, type ShowState, type ViewerMessage } from "./watch-state";

type Frame = { match: string; status: FrameStatus; message?: string; attempt: number };

/** The reveal, by hand or when the last game ends. `already_revealed` is a success: someone got there first. */
function useReveal(t: Tournament, idx: number, alreadyPublic: boolean) {
  const api = useApi();
  const call = useTournamentWrite(t.id, () => api.revealPairing(t.id, idx));
  const [here, setHere] = useState(false);
  const run = () =>
    call.mutateAsync().then(
      () => setHere(true),
      (e: unknown) => {
        if (isAlreadyRevealed(e)) setHere(true);
        else throw e;
      },
    );
  const revealed = alreadyPublic || here;
  const error = call.error && !isAlreadyRevealed(call.error) && !revealed ? call.error : null;
  return { run, revealed, error, pending: call.isPending };
}

export function LiveShow({ t, placed, series }: { t: Tournament; placed: PlacedPairing; series: Series }) {
  const p = placed.pairing;
  const games = [...series.matches].sort((x, y) => x.index - y.index);
  const store = sessionStore();
  const [show, setShow] = useState<ShowState>(() => loadShow(store, series.series_id, games));
  const [autoReveal, setAutoReveal] = useState(loadAutoReveal);
  const current = games[show.game];
  const [frame, setFrame] = useState<Frame>({ match: current?.match_id ?? "", status: "loading", attempt: 0 });
  const [asking, setAsking] = useState(false);
  const reveal = useReveal(t, p.idx, p.state === "done");
  const autoTried = useRef(false);
  const nextButton = useRef<HTMLButtonElement>(null);

  useEffect(() => saveShow(store, series.series_id, show), [store, series.series_id, show]);

  const ended = new Set(show.ended);
  const currentEnded = current !== undefined && ended.has(current.match_id);
  const allEnded = games.length > 0 && games.every((g) => ended.has(g.match_id));
  const isLast = show.game >= games.length - 1;

  useEffect(() => {
    if (allEnded && autoReveal && !reveal.revealed && !autoTried.current) {
      autoTried.current = true;
      reveal.run().catch(() => undefined); // The error is on screen from `reveal.error`.
    }
  });

  useEffect(() => {
    if (currentEnded && !isLast) nextButton.current?.focus();
  }, [currentEnded, isLast]);

  if (!current) {
    return <Notice tone="warn" title="This series has no games">The server sent the pairing's series without its games. Reload, or reveal from the run sheet.</Notice>;
  }

  const endCurrent = () => setShow((s) => (s.ended.includes(current.match_id) ? s : { ...s, ended: [...s.ended, current.match_id] }));
  const onMessage = (m: ViewerMessage) => {
    if (m.type === "ended") endCurrent();
    else setFrame((f) => ({ ...f, match: current.match_id, status: m.type === "ready" ? "ready" : "error", message: m.message }));
  };
  const next = () => {
    setShow((s) => ({ ...s, game: Math.min(s.game + 1, games.length - 1) }));
    setFrame({ match: games[show.game + 1]?.match_id ?? "", status: "loading", attempt: 0 });
  };
  const score = scoreByTeam(games, ended);
  const final = reveal.revealed && p.games_won ? p.games_won : null;
  const revealManually = () => (allEnded ? void reveal.run().catch(() => undefined) : setAsking(true));

  return (
    <div className="flex flex-col gap-4">
      <header className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <div className="min-w-0 flex-1 basis-48">
          <h1 className="truncate text-xl font-semibold text-ink">{placed.label}</h1>
          <p className="truncate text-sm text-ink-3">
            {t.name} · Game {show.game + 1} of {games.length}
          </p>
        </div>
        <Scoreboard p={placed} game={current} a={final ? final[0] : (score.get(p.a ?? "") ?? 0)} b={final ? final[1] : (score.get(p.b ?? "") ?? 0)} />
        <div className="flex flex-1 basis-64 flex-wrap items-center justify-end gap-3">
          <Switch
            label="Reveal when playback ends"
            checked={autoReveal}
            disabled={reveal.revealed}
            onCheckedChange={(on) => {
              setAutoReveal(on);
              saveAutoReveal(on);
            }}
          />
          {!reveal.revealed && (
            <Button size="sm" variant={allEnded && !autoReveal ? "primary" : "ghost"} loading={reveal.pending} onClick={revealManually}>
              Reveal result
            </Button>
          )}
        </div>
      </header>

      <GameStatus
        game={show.game + 1}
        of={games.length}
        status={frame.match === current.match_id ? frame.status : "loading"}
        message={frame.message}
        ended={currentEnded}
        hasReplay={current.replay_url !== null}
        nextRef={nextButton}
        onNext={next}
        onReload={() => setFrame((f) => ({ match: current.match_id, status: "loading", attempt: f.attempt + 1 }))}
        onSkip={endCurrent}
      />
      {reveal.error && (
        <Notice
          tone="bad"
          title="The result was not revealed"
          action={
            <Button size="sm" onClick={() => void reveal.run().catch(() => undefined)}>
              Try again
            </Button>
          }
        >
          {refusalText(reveal.error)}
        </Notice>
      )}
      {reveal.revealed && <Revealed t={t} placed={placed} toNext={nextReady(t, p.idx)} />}

      {current.replay_url !== null && (
        <ViewerFrame
          key={`${current.match_id}:${frame.attempt}`}
          replay={current.replay_url}
          // Stays live after a reveal too: switching modes would reload the game being shown.
          live
          title={`Game ${show.game + 1} of ${games.length}, ${p.a_name ?? ""} v ${p.b_name ?? ""}`}
          onMessage={onMessage}
        />
      )}

      <Confirm
        open={asking}
        onOpenChange={setAsking}
        title="Reveal before the replay has finished?"
        description="The result becomes public now, while the games are still playing here. Anyone watching the bracket sees it before the stream does."
        confirmLabel="Reveal result"
        variant="primary"
        onConfirm={() => reveal.run().catch((e: unknown) => Promise.reject(new Error(refusalText(e))))}
      />
    </div>
  );
}
