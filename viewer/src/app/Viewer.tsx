// One loaded match: derives the timeline once, runs playback, and lays out the stage and the panels.

import { useEffect, useMemo } from "react";
import type { Replay } from "../data/replay";
import { BotLog } from "../panels/BotLog";
import { Controls } from "../panels/Controls";
import { StatsPanel } from "../panels/StatsPanel";
import { TurnLog } from "../panels/TurnLog";
import { DEFAULT_AVATARS } from "../stage/avatars";
import { Stage } from "../stage/Stage";
import { classify } from "../timeline/classify";
import { stageView } from "../timeline/pose";
import { buildTimeline, locate, turnAt } from "../timeline/timeline";
import { TIMING } from "../timeline/timing";
import { usePlayback, type Playback } from "./usePlayback";

function useKeys(playback: Playback, turn: number, turns: number) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      // A focused field handles its own keys, and a focused button its Space and Enter (else they would act
      // here and click the button as well).
      if (target && ["INPUT", "SELECT", "TEXTAREA"].includes(target.tagName)) return;
      if (target?.tagName === "BUTTON" && (e.key === " " || e.key === "Enter")) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const jump = (n: number) => playback.seekTurn(Math.max(0, Math.min(turns, turn + n)));
      switch (e.key) {
        case " ":
          playback.toggle();
          break;
        case "ArrowRight":
          if (e.shiftKey) jump(10);
          else playback.step(1);
          break;
        case "ArrowLeft":
          if (e.shiftKey) jump(-10);
          else playback.step(-1);
          break;
        case "Home":
          playback.restart();
          break;
        case "End":
          playback.seekTurn(turns);
          break;
        case "+":
        case "=":
          playback.faster(1);
          break;
        case "-":
          playback.faster(-1);
          break;
        default:
          return;
      }
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [playback, turn, turns]);
}

export function Viewer({ replay }: { replay: Replay }) {
  const classes = useMemo(() => replay.turns.map((t) => classify(t, replay.codes)), [replay]);
  const tl = useMemo(() => buildTimeline(classes, TIMING), [classes]);
  const playback = usePlayback(tl, true);
  const cursor = locate(tl, playback.time);
  const view = stageView(replay, classes, cursor);
  const turn = turnAt(tl, playback.time);
  useKeys(playback, turn, tl.turns.length);
  return (
    <div className="viewer">
      <div className="main-col">
        <Stage replay={replay} view={view} avatars={DEFAULT_AVATARS} />
        <Controls tl={tl} playback={playback} turn={turn} />
        <BotLog replay={replay} turn={Math.min(turn, replay.turns.length - 1)} />
      </div>
      <div className="side-col">
        <StatsPanel replay={replay} />
        <TurnLog replay={replay} classes={classes} turn={turn} onPick={playback.seekTurn} />
      </div>
    </div>
  );
}
