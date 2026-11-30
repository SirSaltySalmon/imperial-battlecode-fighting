// Play and pause, stepping, speed, and the scrubber over turns with markers for what happened.

import type { Playback } from "../app/usePlayback";
import type { MatchTimeline } from "../timeline/timeline";
import { SPEEDS } from "../timeline/timing";

interface Props {
  tl: MatchTimeline;
  playback: Playback;
  /** The turn the cursor is in; tl.turns.length at the end. */
  turn: number;
}

/** A marker's class, from the most notable thing in a turn. */
function marker(t: MatchTimeline["turns"][number]): string | null {
  if (t.cls.ko) return "ko";
  if (t.cls.rebootStart) return "reboot";
  if (t.cls.kind === "block") return "block";
  if (t.cls.damage) return t.cls.clash ? "clash" : "hit";
  return null;
}

function Scrubber({ tl, playback, turn }: Props) {
  const count = tl.turns.length;
  return (
    <div className="scrubber">
      <div className="markers" aria-hidden>
        {tl.turns.map((t) => {
          const kind = marker(t);
          if (!kind) return null;
          // The range puts value v at v / count of its track.
          const at = (t.turn / count) * 100;
          return <i key={t.turn} className={`marker m-${kind}`} style={{ left: `${at}%` }} title={`turn ${t.turn}: ${kind}`} />;
        })}
      </div>
      <input
        type="range"
        min={0}
        max={count}
        step={1}
        value={turn}
        aria-label="turn"
        onChange={(e) => playback.seekTurn(Number(e.target.value))}
      />
    </div>
  );
}

export function Controls(props: Props) {
  const { tl, playback, turn } = props;
  const atEnd = turn >= tl.turns.length;
  return (
    <section className="controls">
      <div className="buttons">
        <button onClick={playback.restart} title="Start of the match (Home)">
          |&lt;
        </button>
        <button onClick={() => playback.step(-1)} title="Previous turn (Left)">
          &lt; turn
        </button>
        <button className="play" onClick={playback.toggle} title="Play or pause (Space)">
          {playback.playing ? "pause" : atEnd ? "replay" : "play"}
        </button>
        <button onClick={() => playback.step(1)} title="Next turn (Right)">
          turn &gt;
        </button>
        <button onClick={() => playback.seek(tl.duration)} title="End of the match (End)">
          &gt;|
        </button>
        <label className="speed" title="Playback speed (- and +)">
          speed
          <select value={playback.speed} onChange={(e) => playback.setSpeed(Number(e.target.value))}>
            {SPEEDS.map((s) => (
              <option key={s} value={s}>
                {s}x
              </option>
            ))}
          </select>
        </label>
        <span className="position">
          {atEnd ? `end (${tl.turns.length} turns)` : `turn ${turn} / ${tl.turns.length - 1}`}
        </span>
      </div>
      <Scrubber {...props} />
      <div className="legend muted">
        <i className="marker m-hit" /> hit <i className="marker m-clash" /> clash <i className="marker m-block" /> block{" "}
        <i className="marker m-reboot" /> reboot <i className="marker m-ko" /> K.O. · keys: Space, Left/Right (Shift: 10
        turns), Home/End, - +
      </div>
    </section>
  );
}
