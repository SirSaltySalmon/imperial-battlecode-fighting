// The motion tokens for `motion/react`, matching the CSS ones in styles/app.css. docs/DESIGN.md, "Motion",
// says when something may move at all.

import type { Transition } from "motion/react";

/** Arriving and leaving. */
export const easeOut = [0.23, 1, 0.32, 1] as const;
/** Moving across the screen while staying on it. */
export const easeInOut = [0.77, 0, 0.175, 1] as const;

/** Seconds. `fast`: feedback to a press; `base`: a state change; `slow`: an overlay or something that travels. */
export const duration = { fast: 0.12, base: 0.18, slow: 0.26 } as const;

export const transition = {
  fast: { duration: duration.fast, ease: easeOut },
  base: { duration: duration.base, ease: easeOut },
  slow: { duration: duration.slow, ease: easeOut },
} satisfies Record<string, Transition>;
