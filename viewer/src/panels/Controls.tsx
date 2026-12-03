// Play and pause, stepping, speed, and the scrubber over turns with markers for what happened.
//
// In live mode the scrubber spans the ruleset's turn limit, marks only turns already watched, shows how far
// has been watched, and no total turn count is written until the match has been watched to its end.

import type { Playback } from "../app/usePlayback";
import { settledTurns, turnAt, type MatchTimeline } from "../timeline/timeline";
import { SPEEDS } from "../timeline/timing";

interface Props {
  tl: MatchTimeline;
  playback: Playback;
  /** The turn the cursor is in; tl.turns.length at the end. */
  turn: number;
  /** Turns the scrubber spans (`scrubberSpan`). */
  span: number;
  live: boolean;
}

/** A marker's class, from the most notable thing in a turn. */
function marker(t: MatchTimeline["turns"][number]): string | null {
  if (t.cls.ko) return "ko";
  if (t.cls.rebootStart) return "reboot";
  if (t.cls.kind === "block") return "block";
  if (t.cls.damage) return t.cls.clash ? "clash" : "hit";
  return null;
}

function Scrubber({ tl, playback, turn, span, live }: Props) {
  const shown = settledTurns(tl, playback.frontier);
  // The range puts value v at v / span of its track.
  const watched = (turnAt(tl, playback.frontier) / span) * 100;
  return (
    <div className="scrubber">
      <div className="markers" aria-hidden>
        {live && !playback.ended && <i className="unwatched" style={{ left: `${watched}%` }} />}
        {tl.turns.slice(0, shown).map((t) => {
          const kind = marker(t);
          if (!kind) return null;
          return (
            <i key={t.turn} className={`marker m-${kind}`} style={{ left: `${(t.turn / span) * 100}%` }} title={`turn ${t.turn}: ${kind}`} />
          );
        })}
      </div>
      <input
        type="range"
        min={0}
        max={span}
        step={1}
        value={turn}
        aria-label="turn"
        onChange={(e) => playback.seekTurn(Number(e.target.value))}
      />
    </div>
  );
}

function position(tl: MatchTimeline, turn: number, hideTotal: boolean): string {
  if (hideTotal) return `Turn ${turn}`;
  return turn >= tl.turns.length ? `End (${tl.turns.length} turns)` : `Turn ${turn} / ${tl.turns.length - 1}`;
}

export function Controls(props: Props) {
  const { tl, playback, turn, live } = props;
  const atEnd = turn >= tl.turns.length;
  const hideTotal = live && !playback.ended;
  return (
    <section className="controls">
      <div className="buttons">
        <button onClick={playback.restart} title="Start of the match (Home)">
          |&lt;
        </button>
        <button onClick={() => playback.step(-1)} title="Previous turn (Left)">
          &lt; Turn
        </button>
        <button className="play" onClick={playback.toggle} title="Play or pause (Space)">
          {playback.playing ? "Pause" : atEnd ? "Replay" : "Play"}
        </button>
        <button onClick={() => playback.step(1)} title="Next turn (Right)">
          Turn &gt;
        </button>
        <button
          onClick={() => playback.seek(hideTotal ? playback.frontier : tl.duration)}
          title={hideTotal ? "Furthest point watched (End)" : "End of the match (End)"}
        >
          &gt;|
        </button>
        <label className="speed" title="Playback speed (- and +)">
          Speed
          <select value={playback.speed} onChange={(e) => playback.setSpeed(Number(e.target.value))}>
            {SPEEDS.map((s) => (
              <option key={s} value={s}>
                {s}x
              </option>
            ))}
          </select>
        </label>
        <span className="position">{position(tl, turn, hideTotal)}</span>
      </div>
      <Scrubber {...props} />
      <div className="legend">
        <i className="marker m-hit" /> hit <i className="marker m-clash" /> clash <i className="marker m-block" /> block{" "}
        <i className="marker m-reboot" /> reboot <i className="marker m-ko" /> K.O. · keys: Space, Left/Right (Shift: 10
        turns), Home/End, - +
      </div>
    </section>
  );
}
