// Every turn as a row: both actions, both outcomes by name, damage taken, and the kind of exchange. The
// row of the current turn is highlighted and kept in view; clicking a row goes to that turn. Only the first
// `shown` turns have a row: in live mode, the turns watched so far.

import { memo, useEffect, useRef } from "react";
import type { Replay } from "../data/replay";
import { KIND_LABELS, type TurnClass } from "../timeline/classify";
import { SideName } from "./SideName";

interface Props {
  replay: Replay;
  classes: TurnClass[];
  turn: number;
  /** Rows to show, from turn 0. */
  shown: number;
  onPick(turn: number): void;
}

const Rows = memo(function Rows({ replay, classes, shown, onPick }: Omit<Props, "turn">) {
  const { codes } = replay;
  return (
    <>
      {replay.turns.slice(0, shown).map((t, i) => (
        <tr key={i} data-turn={i} onClick={() => onPick(i)} className={`kind-${classes[i].kind}`}>
          <td>{t.turn}</td>
          {([0, 1] as const).map((side) => (
            <td key={side} className="cell-robot">
              <strong>{codes.action(t.actions[side]).label}</strong>
              <span className="outcomes">{codes.outcomeNames(t.outcomes[side]).join(", ").replace(/_/g, " ")}</span>
              {t.damage[side] > 0 && <span className="dmg">-{t.damage[side]}</span>}
              <span className="pos">
                {t.from[side]}
                {t.to[side] !== t.from[side] ? ` to ${t.to[side]}` : ""}
              </span>
            </td>
          ))}
          <td>
            {KIND_LABELS[classes[i].kind]}
            {classes[i].ko ? ", K.O." : ""}
          </td>
        </tr>
      ))}
    </>
  );
});

export function TurnLog({ replay, classes, turn, shown, onPick }: Props) {
  const body = useRef<HTMLTableSectionElement>(null);
  useEffect(() => {
    const rows = body.current;
    if (!rows) return;
    rows.querySelector(".current")?.classList.remove("current");
    // A turn still being played has no row yet: keep the newest row in view instead.
    const current = rows.querySelector<HTMLElement>(`tr[data-turn="${turn}"]`);
    current?.classList.add("current");
    const row = current ?? (rows.lastElementChild as HTMLElement | null);
    if (!row) return;
    const box = rows.closest(".scroll");
    if (box) {
      const top = row.offsetTop - box.clientHeight / 2;
      box.scrollTop = Math.max(0, top);
    }
  }, [turn, shown]);
  return (
    <section className="panel turnlog">
      <h2>Turns</h2>
      <div className="scroll">
        <table>
          <thead>
            <tr>
              <th>Turn</th>
              <th>
                <SideName name={replay.names[0]} side={0} />
              </th>
              <th>
                <SideName name={replay.names[1]} side={1} />
              </th>
              <th>Exchange</th>
            </tr>
          </thead>
          <tbody ref={body}>
            <Rows replay={replay} classes={classes} shown={shown} onPick={onPick} />
          </tbody>
        </table>
      </div>
    </section>
  );
}
