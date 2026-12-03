// Each bot's own output: its log lines up to the current turn (newest first) and the fuel it used per turn.

import { memo } from "react";
import type { Replay } from "../data/replay";
import { upTo, type RobotRecords } from "../data/records";
import { SideName } from "./SideName";

const LOG_LINES = 60;
const FUEL_TURNS = 40;

function Side({ name, side, records, turn, budget }: { name: string; side: 0 | 1; records: RobotRecords; turn: number; budget: number }) {
  if (!records.present) {
    return (
      <div className="botlog-side">
        <h3>
          <SideName name={name} side={side} />
        </h3>
        <p className="muted">This replay has no logs or fuel for this side (redacted).</p>
      </div>
    );
  }
  const fuel = upTo(records.fuel, turn, FUEL_TURNS);
  const now = fuel.length && fuel[fuel.length - 1].turn === turn ? fuel[fuel.length - 1] : null;
  const top = Math.max(1, ...fuel.map((f) => f.used));
  const lines = upTo(records.logs, turn, LOG_LINES);
  return (
    <div className="botlog-side">
      <h3>
        <SideName name={name} side={side} />
      </h3>
      <div className="fuel-now">
        {now
          ? `turn ${turn}: ${now.used.toLocaleString()} fuel of ${budget.toLocaleString()}${now.outOfFuel ? ", RAN OUT" : ""}`
          : `turn ${turn}: no fuel record`}
      </div>
      <div className="fuel-bars" title={`fuel per turn, last ${FUEL_TURNS} turns, scaled to the largest`}>
        {fuel.map((f) => (
          <i
            key={f.turn}
            className={`${f.outOfFuel ? "out" : ""} ${f.turn === turn ? "now" : ""}`}
            style={{ height: `${(f.used / top) * 100}%` }}
            title={`turn ${f.turn}: ${f.used} fuel${f.outOfFuel ? ", ran out" : ""}`}
          />
        ))}
      </div>
      <pre className="log">
        {lines.length ? lines.map((l) => `${l.turn}: ${l.text.replace(/\n$/, "")}`).reverse().join("\n") : "(no log output yet)"}
      </pre>
    </div>
  );
}

/** Memoized: the page re-renders every animation frame, the turn changes far less often. */
export const BotLog = memo(function BotLog({ replay, turn }: { replay: Replay; turn: number }) {
  return (
    <section className="panel botlog">
      <h2>Bot logs and fuel</h2>
      <div className="botlog-sides">
        {([0, 1] as const).map((side) => (
          <Side
            key={side}
            name={replay.names[side]}
            side={side}
            records={replay.records[side]}
            turn={turn}
            budget={Math.round(replay.rules.fuel_per_turn * replay.header.bots[side].fuel_multiplier)}
          />
        ))}
      </div>
    </section>
  );
});
