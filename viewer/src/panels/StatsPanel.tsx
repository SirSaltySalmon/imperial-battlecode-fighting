// End-of-match statistics from the engine's summary, side by side.

import type { Replay } from "../data/replay";
import type { RobotSummary } from "../data/types";
import { resultText } from "../text";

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

export function StatsPanel({ replay }: { replay: Replay }) {
  const { summary, names, rules, header } = replay;
  const winner = replay.frames[replay.frames.length - 1].winner;
  return (
    <section className="panel stats">
      <h2>Match</h2>
      <p>
        <strong>{resultText(names, winner, summary.end)}</strong> after {summary.turns} turns. Final HP{" "}
        {summary.hp[0]} to {summary.hp[1]}.
      </p>
      <p className="muted">
        seed {header.seed} · engine {header.engine_version} · rules {header.ruleset_hash}
      </p>
      <table>
        <thead>
          <tr>
            <th />
            <th>{names[0]}</th>
            <th>{names[1]}</th>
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
