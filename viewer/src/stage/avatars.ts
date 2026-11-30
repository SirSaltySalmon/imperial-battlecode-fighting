// What a robot looks like, as data. The stage draws every robot with one `Robot` component, which hands
// the avatar and the current pose to the drawing the avatar names (`drawings.tsx`). To add a look, add an
// avatar here; to add a new way of drawing (sprites, SVG rigs), add a drawing and name it.

export interface AvatarParts {
  head: "box" | "dome";
  /** The front of the head. */
  eye: "visor" | "dot";
  /** What the robot strikes with. */
  arm: "fist" | "blade";
}

export interface Avatar {
  name: string;
  bodyColor: string;
  accentColor: string;
  parts: AvatarParts;
  /** Key of `DRAWINGS`. */
  drawing: string;
}

/** The two built-in looks: robot 0 (left) and robot 1 (right). */
export const DEFAULT_AVATARS: [Avatar, Avatar] = [
  {
    name: "Ember",
    bodyColor: "#c2410c",
    accentColor: "#fed7aa",
    parts: { head: "box", eye: "visor", arm: "fist" },
    drawing: "placeholder",
  },
  {
    name: "Tide",
    bodyColor: "#1d4ed8",
    accentColor: "#bfdbfe",
    parts: { head: "dome", eye: "dot", arm: "blade" },
    drawing: "placeholder",
  },
];
