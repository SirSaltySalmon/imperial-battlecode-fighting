// How long each phase of a turn is shown, in milliseconds at 1x speed. This is the only place the viewer's
// tempo is set: tune the feel of a fight here.
//
//   startup  the picked actions are announced (and movement happens); always present
//   hitstop  a held freeze when actions meet: present only for clashes (see `TurnClass.clash`)
//   resolve  damage and knockback applied, bars change
//   recover  the result stays on screen before the next turn
//
// Turns that are not a clash (`TurnClass.clash`: moves, whiffs and plain hits) are most of a match and say
// little, so they pass quickly; the time goes to the turns where the two actions met.

import type { TurnKind } from "./classify";

export interface PhaseDurations {
  startup: number;
  hitstop: number;
  resolve: number;
  recover: number;
}

export interface Timing {
  /** Durations by kind of turn. A `hitstop` of 0 leaves the phase out. */
  kinds: Record<TurnKind, PhaseDurations>;
  /** Added to `recover` when a robot is knocked out, so the end of the fight reads. */
  koHold: number;
  /** Added to `recover` when a robot starts rebooting. */
  rebootHold: number;
}

const QUICK: PhaseDurations = { startup: 110, hitstop: 0, resolve: 60, recover: 20 };
const WHIFF: PhaseDurations = { startup: 150, hitstop: 0, resolve: 120, recover: 50 };
const HIT: PhaseDurations = { startup: 200, hitstop: 0, resolve: 200, recover: 120 };
const CLASH: PhaseDurations = { startup: 420, hitstop: 260, resolve: 300, recover: 220 };

export const TIMING: Timing = {
  kinds: {
    move: QUICK,
    whiff: WHIFF,
    hit: HIT,
    trade: CLASH,
    block: CLASH,
    feint_break: CLASH,
    counter: CLASH,
    charged_win: { ...CLASH, hitstop: 340 },
  },
  koHold: 900,
  rebootHold: 250,
};

/** Playback speeds offered, as multipliers of the durations above. */
export const SPEEDS = [0.25, 0.5, 1, 2, 4, 8] as const;
