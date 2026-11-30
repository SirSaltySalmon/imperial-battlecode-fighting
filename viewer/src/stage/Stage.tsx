// The arena: a row of tiles, two robots, their HUDs and a banner naming the exchange.

import type { Avatar } from "./avatars";
import { Hud } from "./Hud";
import { Robot } from "./Robot";
import type { Replay } from "../data/replay";
import { KIND_LABELS } from "../timeline/classify";
import type { StageView } from "../timeline/pose";
import { resultText } from "../text";

interface Props {
  replay: Replay;
  view: StageView;
  avatars: [Avatar, Avatar];
}

function banner(replay: Replay, view: StageView): string {
  if (!view.cls) {
    return resultText(replay.names, replay.frames[replay.frames.length - 1].winner, replay.summary.end);
  }
  const { cls } = view;
  const parts = [KIND_LABELS[cls.kind]];
  if (cls.ko) parts.push("K.O.");
  if (cls.rebootStart) parts.push("reboot");
  return parts.join(" · ");
}

export function Stage({ replay, view, avatars }: Props) {
  const width = replay.frames[0].width;
  const lastFrame = replay.frames[replay.frames.length - 1];
  const ended = view.cls === null;
  const tone = view.cls ? (view.cls.clash ? "clash" : view.cls.damage ? "hit" : "calm") : "end";
  return (
    <section className="stage">
      <div className="huds">
        {view.robots.map((r) => (
          <Hud
            key={r.side}
            name={replay.names[r.side]}
            avatar={avatars[r.side]}
            view={r}
            rules={replay.rules}
            winner={ended && lastFrame.winner === r.side}
          />
        ))}
      </div>
      <div className={`banner tone-${tone}`}>
        <span className="banner-turn">{ended ? `after ${view.turn} turns` : `turn ${view.turn}`}</span>
        <span className="banner-text">{banner(replay, view)}</span>
        {view.robots[0].phase !== "end" && <span className="banner-phase">{view.robots[0].phase}</span>}
      </div>
      <div className="arena" style={{ ["--tiles" as string]: width }}>
        <div className="tiles">
          {Array.from({ length: width }, (_, i) => (
            <div key={i} className="tile">
              <span>{i}</span>
            </div>
          ))}
        </div>
        {view.robots.map((r) => (
          <Robot key={r.side} avatar={avatars[r.side]} view={r} width={width} />
        ))}
      </div>
    </section>
  );
}
