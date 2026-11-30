// One robot on the stage, for any avatar: places it on its tile, applies the motion, writes its picked
// action and its reactions, and hands the drawing to the avatar's drawing component.

import type { Avatar } from "./avatars";
import { DRAWINGS } from "./drawings";
import { FEEDBACK_TEXT } from "./feedback";
import { motionOf } from "./motion";
import type { RobotView } from "../timeline/pose";

interface Props {
  avatar: Avatar;
  view: RobotView;
  /** Tiles in the arena, to turn tiles into a share of the stage width. */
  width: number;
}

export function Robot({ avatar, view, width }: Props) {
  const motion = motionOf(view);
  const facing = view.side === 0 ? 1 : -1;
  const tile = 100 / width;
  // Shake alternates with time inside the phase; the amplitude comes from the motion.
  const shake = motion.shake * (Math.floor(view.progress * 12) % 2 === 0 ? 1 : -1);
  const dx = (motion.lunge * facing + shake) * tile;
  const left = (view.x + 0.5) * tile + dx;
  const Drawing = DRAWINGS[avatar.drawing] ?? DRAWINGS.placeholder;
  const action = view.chosen ? view.chosen.label : "match over";
  return (
    <div
      className={`robot side-${view.side} phase-${view.phase} flash-${motion.flash ?? "none"}`}
      style={{ left: `${left}%`, bottom: `${motion.lift * 60}px`, width: `${tile}%` }}
      data-testid={`robot-${view.side}`}
    >
      <div className="robot-action" title="the action the bot picked this turn">
        {action}
      </div>
      <div className="robot-feedback">
        {view.feedback.map((f) => (
          <span key={f} className={`fb tone-${FEEDBACK_TEXT[f].tone}`}>
            {FEEDBACK_TEXT[f].text}
          </span>
        ))}
        {view.damage > 0 && <span className="fb tone-bad">-{view.damage}</span>}
      </div>
      <div className="robot-figure" style={{ transform: `scaleX(${facing})` }}>
        <Drawing avatar={avatar} pose={motion.pose} />
      </div>
    </div>
  );
}
