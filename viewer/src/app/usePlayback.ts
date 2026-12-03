// A time cursor over a match timeline, advanced by animation frames while playing.
//
// In live mode the cursor also keeps a frontier, the furthest time watched. Seeking moves freely between the
// start and the frontier and never past it; only playing forward (or stepping one turn forward) moves the
// frontier on. Outside live mode the frontier is the end of the match from the start.

import { useCallback, useEffect, useRef, useState } from "react";
import { moveTo, stepBack, stepForward, timeOfTurn, watchedToEnd, type MatchTimeline } from "../timeline/timeline";
import { SPEEDS } from "../timeline/timing";

export interface Playback {
  time: number;
  playing: boolean;
  speed: number;
  /** The furthest time watched; the end of the match outside live mode. */
  frontier: number;
  /** The frontier has reached the last turn's outcome: the result may be shown. */
  ended: boolean;
  toggle(): void;
  /** Go to a time, held to the frontier. */
  seek(time: number): void;
  /** Paused at the very start, before turn 0's startup. */
  restart(): void;
  /** Go to a turn settled (or the end), held to the frontier. */
  seekTurn(turn: number): void;
  /** Step one turn; forward may move the frontier on by that turn. */
  step(delta: 1 | -1): void;
  setSpeed(speed: number): void;
  faster(delta: 1 | -1): void;
}

export function usePlayback(tl: MatchTimeline, autoplay: boolean, live = false): Playback {
  const [time, setTimeState] = useState(0);
  const [frontier, setFrontierState] = useState(live ? 0 : tl.duration);
  const [playing, setPlaying] = useState(autoplay);
  const [speed, setSpeed] = useState(1);
  // The loop reads and writes the time through refs, so a frame never sees a stale value.
  const timeRef = useRef(0);
  const frontierRef = useRef(frontier);
  const speedRef = useRef(speed);
  speedRef.current = speed;

  /** Move to `t`; `advance` lets it pass the frontier and carry the frontier along. */
  const setTime = useCallback(
    (t: number, advance: boolean) => {
      const next = moveTo(tl, { time: timeRef.current, frontier: frontierRef.current }, t, advance);
      timeRef.current = next.time;
      setTimeState(next.time);
      if (next.frontier !== frontierRef.current) {
        frontierRef.current = next.frontier;
        setFrontierState(next.frontier);
      }
    },
    [tl],
  );

  useEffect(() => {
    if (!playing) return;
    let last = performance.now();
    let id = requestAnimationFrame(function frame(now) {
      const dt = Math.min(100, now - last);
      last = now;
      setTime(timeRef.current + dt * speedRef.current, true);
      if (timeRef.current >= tl.duration) setPlaying(false);
      else id = requestAnimationFrame(frame);
    });
    return () => cancelAnimationFrame(id);
  }, [playing, tl, setTime]);

  // Stable, so memoized panels that only seek do not re-render every frame.
  const seekTurn = useCallback(
    (turn: number) => {
      setPlaying(false);
      setTime(timeOfTurn(tl, turn), false);
    },
    [tl, setTime],
  );

  return {
    time,
    playing,
    speed,
    frontier,
    ended: watchedToEnd(tl, frontier),
    toggle: () => {
      // Play from the start again once the end is reached.
      if (!playing && timeRef.current >= tl.duration) setTime(0, false);
      setPlaying(!playing);
    },
    seek: (t) => setTime(t, false),
    restart: () => {
      setPlaying(false);
      setTime(0, false);
    },
    seekTurn,
    step: (delta) => {
      setPlaying(false);
      if (delta > 0) setTime(stepForward(tl, timeRef.current), true);
      else setTime(stepBack(tl, timeRef.current), false);
    },
    setSpeed,
    faster: (delta) => {
      const i = SPEEDS.indexOf(speed as (typeof SPEEDS)[number]);
      setSpeed(SPEEDS[Math.max(0, Math.min(SPEEDS.length - 1, (i < 0 ? 2 : i) + delta))]);
    },
  };
}
