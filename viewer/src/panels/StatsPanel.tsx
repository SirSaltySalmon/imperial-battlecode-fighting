// End-of-match statistics from the engine's summary, side by side. In live mode they wait, hatched, until
// the match has been watched to its end: until then the panel names the bots and the replay only.

import type { Replay } from "../data/replay";
import type { RobotSummary } from "../data/types";
import { resultText } from "../text";
import { SideName } from "./SideName";

const COUNTS: [keyof RobotSummary, string][] = [
  ["landed", "landed (did damage)"],
  ["hit", "hit (took damage)"],
  ["blocked", "blocked an attack"],
  ["was_blocked", "attack was blocked"],
  ["whiffed", "whiffed"],
  ["block_failed", "block failed"],
  ["unaffordable", "unaffordable"],
  ["reboots", "reboots"],
  ["turns_rebooting", "turns rebooting"],
  ["knocked_back", "knocked back"],
  ["advanced", "advanced after a hit"],
  ["moved", "moved"],
  ["move_blocked", "move blocked"],
  ["damage_dealt", "damage dealt"],
  ["damage_taken", "damage taken"],
];

function Provenance({ replay }: { replay: Replay }) {
  const { header } = replay;
  return (
    <p className="muted provenance">
      seed <code>{header.seed}</code> · engine <code>{header.engine_version}</code> · rules{" "}
      <code title={header.ruleset_hash}>{header.ruleset_hash.slice(0, 8)}</code>
    </p>
  );
}

/** `revealed` is false in live mode until the match has been watched to its end. */
export function StatsPanel({ replay, revealed }: { replay: Replay; revealed: boolean }) {
  const { summary, names, rules } = replay;
  if (!revealed) {
    return (
      <section className="panel stats">
        <h2>Match</h2>
        <p className="sides">
          <SideName name={names[0]} side={0} /> <span className="muted">vs</span> <SideName name={names[1]} side={1} />
        </p>
        <div className="sealed">The result and the match statistics appear when the match ends.</div>
        <Provenance replay={replay} />
      </section>
    );
  }
  const winner = replay.frames[replay.frames.length - 1].winner;
  return (
    <section className="panel stats">
      <h2>Match</h2>
      <p className="result">
        <strong>{resultText(names, winner, summary.end)}</strong> after {summary.turns} turns. Final HP{" "}
        {summary.hp[0]} to {summary.hp[1]}.
      </p>
      <Provenance replay={replay} />
      <table>
        <thead>
          <tr>
            <th />
            <th>
              <SideName name={names[0]} side={0} />
            </th>
            <th>
              <SideName name={names[1]} side={1} />
            </th>
          </tr>
        </thead>
        <tbody>
          <tr className="group">
            <td colSpan={3}>actions chosen</td>
          </tr>
          {rules.actions.map((name) => (
            <tr key={name}>
              <td>{name.replace(/_/g, " ")}</td>
              <td>{summary.robots[0].actions[name] ?? 0}</td>
              <td>{summary.robots[1].actions[name] ?? 0}</td>
            </tr>
          ))}
          <tr className="group">
            <td colSpan={3}>what happened</td>
          </tr>
          {COUNTS.map(([key, label]) => (
            <tr key={key}>
              <td>{label}</td>
              <td>{String(summary.robots[0][key])}</td>
              <td>{String(summary.robots[1][key])}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
