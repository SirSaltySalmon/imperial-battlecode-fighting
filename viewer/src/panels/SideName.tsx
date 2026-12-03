// A side of the match by name, with its colour mark.

/** A side's name with its colour mark: Ember for robot 0, Tide for robot 1. */
export function SideName({ name, side }: { name: string; side: 0 | 1 }) {
  return (
    <span className="side-name" title={name}>
      <i className={`side-mark side-${side}`} aria-hidden />
      {name}
    </span>
  );
}
