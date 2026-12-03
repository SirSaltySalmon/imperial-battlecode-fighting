// The viewer frame's place while there is nothing to play yet.

import type { ReactNode } from "react";

/** The frame's place while there is nothing to play yet: hatched, at the frame's size. */
export function FramePlaceholder({ children }: { children: ReactNode }) {
  return (
    <div className="hatch flex aspect-[3/4] sm:aspect-video w-full items-center justify-center rounded-md border border-line bg-surface p-6">
      <div className="flex max-w-md flex-col items-center gap-2 rounded-sm bg-surface px-4 py-3 text-center">{children}</div>
    </div>
  );
}
