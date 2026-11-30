// Ways of drawing a robot. A drawing is a component that gets an avatar and a pose and draws one robot
// facing right inside a box the stage sizes and positions (the stage mirrors it for the robot on the
// right). It never sees time, frames or outcomes, so it can be replaced freely.

import type { ComponentType } from "react";
import type { Avatar } from "./avatars";
import type { Pose } from "./motion";

export interface DrawingProps {
  avatar: Avatar;
  pose: Pose;
}

/** Placeholder art: boxes. The pose is written on the body so every pose is visible while art is missing. */
function Placeholder({ avatar, pose }: DrawingProps) {
  const { bodyColor, accentColor, parts } = avatar;
  const armOut = pose === "strike" ? 34 : pose === "feint" ? 20 : pose === "windup" ? -6 : 8;
  return (
    <div className={`drawing placeholder pose-${pose}`} style={{ ["--body" as string]: bodyColor, ["--accent" as string]: accentColor }}>
      <div className={`ph-head ph-head-${parts.head}`}>
        <div className={`ph-eye ph-eye-${parts.eye}`} />
      </div>
      <div className="ph-body">
        <span className="ph-pose">{pose}</span>
      </div>
      <div className={`ph-arm ph-arm-${parts.arm}`} style={{ transform: `translateX(${armOut}px)` }} />
      {pose === "guard" && <div className="ph-shield" />}
    </div>
  );
}

export const DRAWINGS: Record<string, ComponentType<DrawingProps>> = {
  placeholder: Placeholder,
};
