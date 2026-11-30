// Per robot: the bot's name, HP and energy bars, and the reboot countdown.

import type { Avatar } from "./avatars";
import type { Rules } from "../data/types";
import type { RobotView } from "../timeline/pose";

interface BarProps {
  label: string;
  value: number;
  max: number;
  kind: "hp" | "energy";
}

function Bar({ label, value, max, kind }: BarProps) {
  const share = max > 0 ? Math.max(0, Math.min(1, value / max)) : 0;
  return (
    <div className={`bar bar-${kind}`} title={`${label} ${value} / ${max}`}>
      <span className="bar-label">{label}</span>
      <span className="bar-track">
        <span className="bar-fill" style={{ width: `${share * 100}%` }} />
      </span>
      <span className="bar-value">
        {value}/{max}
      </span>
    </div>
  );
}

interface Props {
  name: string;
  avatar: Avatar;
  view: RobotView;
  rules: Rules;
  winner: boolean;
}

export function Hud({ name, avatar, view, rules, winner }: Props) {
  const { hp, energy, reboot, faulted } = view.state;
  return (
    <div className={`hud side-${view.side}`} style={{ borderColor: avatar.bodyColor }}>
      <div className="hud-name">
        <span className="swatch" style={{ background: avatar.bodyColor }} />
        <strong>{name}</strong>
        <span className="muted"> robot {view.side} ({view.side === 0 ? "left" : "right"})</span>
        {winner && <span className="badge win">WINNER</span>}
        {faulted && <span className="badge warn">CRASHED</span>}
      </div>
      <Bar label="HP" value={hp} max={rules.max_hp} kind="hp" />
      <Bar label="EN" value={energy} max={rules.max_energy} kind="energy" />
      <div className="hud-reboot">{reboot > 0 ? `rebooting: ${reboot} turn${reboot === 1 ? "" : "s"} left` : " "}</div>
    </div>
  );
}
