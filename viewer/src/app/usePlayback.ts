// A time cursor over a match timeline, advanced by animation frames while playing.

import { useCallback, useEffect, useRef, useState } from "react";
import { stepBack, stepForward, timeOfTurn, type MatchTimeline } from "../timeline/timeline";
import { SPEEDS } from "../timeline/timing";

export interface Playback {
  time: number;
  playing: boolean;
  speed: number;
  toggle(): void;
  seek(time: number): void;
  /** Paused at the very start, before turn 0's startup. */
  restart(): void;
  seekTurn(turn: number): void;
  step(delta: 1 | -1): void;
  setSpeed(speed: number): void;
  faster(delta: 1 | -1): void;
}

export function usePlayback(tl: MatchTimeline, autoplay: boolean): Playback {
  const [time, setTimeState] = useState(0);
  const [playing, setPlaying] = useState(autoplay);
  const [speed, setSpeed] = useState(1);
  // The loop reads and writes the time through refs, so a frame never sees a stale value.
  const timeRef = useRef(0);
  const speedRef = useRef(speed);
  speedRef.current = speed;

  const setTime = useCallback(
    (t: number) => {
      timeRef.current = Math.max(0, Math.min(tl.duration, t));
      setTimeState(timeRef.current);
    },
    [tl],
  );

  useEffect(() => {
    if (!playing) return;
    let last = performance.now();
    let id = requestAnimationFrame(function frame(now) {
      const dt = Math.min(100, now - last);
      last = now;
      setTime(timeRef.current + dt * speedRef.current);
      if (timeRef.current >= tl.duration) setPlaying(false);
      else id = requestAnimationFrame(frame);
    });
    return () => cancelAnimationFrame(id);
  }, [playing, tl, setTime]);

  // Stable, so memoized panels that only seek do not re-render every frame.
  const seekTurn = useCallback(
    (turn: number) => {
      setPlaying(false);
      setTime(timeOfTurn(tl, turn));
    },
    [tl, setTime],
  );

  return {
    time,
    playing,
    speed,
    toggle: () => {
      // Play from the start again once the end is reached.
      if (!playing && timeRef.current >= tl.duration) setTime(0);
      setPlaying(!playing);
    },
    seek: setTime,
    restart: () => {
      setPlaying(false);
      setTime(0);
    },
    seekTurn,
    step: (delta) => {
      setPlaying(false);
      setTime(delta > 0 ? stepForward(tl, timeRef.current) : stepBack(tl, timeRef.current));
    },
    setSpeed,
    faster: (delta) => {
      const i = SPEEDS.indexOf(speed as (typeof SPEEDS)[number]);
      setSpeed(SPEEDS[Math.max(0, Math.min(SPEEDS.length - 1, (i < 0 ? 2 : i) + delta))]);
    },
  };
}
