// The JSON the engine produces, as TypeScript. These mirror `game/engine/src/report.rs` (frames, summary,
// rules) and `ibc_replay::Header` (the replay header) field for field; change them together.

/** Two of something, one per robot: index 0 is the robot that starts on the left. */
export type Pair<T> = [T, T];

/** One robot between turns (`report.rs`, `frame`). */
export interface RobotState {
  /** Tile, 0 at the left wall. */
  pos: number;
  hp: number;
  energy: number;
  /** Turns of reboot still to lose, the coming one included; 0 means it acts. */
  reboot: number;
  /** The bot crashed and idles for the rest of the match. */
  faulted: boolean;
}

/** The turn that was just played (`report.rs`, `turn_json`). */
export interface TurnRecord {
  turn: number;
  /** Action ids (`rules.actions` names them). */
  actions: Pair<number>;
  /** Outcome flag sets (`rules.outcomes` names the bits). */
  outcomes: Pair<number>;
  /** Damage each robot took. */
  damage: Pair<number>;
  /** Tiles before the turn. */
  from: Pair<number>;
  /** Tiles after the turn, knockback included. */
  to: Pair<number>;
}

/** The state before turn `turn` is played, with the turn that led to it in `last` (null at the start). */
export interface Frame {
  turn: number;
  width: number;
  finished: boolean;
  /** 0 or 1, null for a draw or while unfinished. */
  winner: number | null;
  robots: Pair<RobotState>;
  last: TurnRecord | null;
}

/** How the match ended (`report.rs`, `end`). */
export type MatchEnd = "unfinished" | "double_ko" | "turn_limit" | "ko";

/** Per robot counts of the summary (`report.rs`, `summary`). */
export interface RobotSummary {
  /** Times each action was chosen, by action name. */
  actions: Record<string, number>;
  landed: number;
  hit: number;
  blocked: number;
  was_blocked: number;
  whiffed: number;
  block_failed: number;
  unaffordable: number;
  turns_rebooting: number;
  reboots: number;
  knocked_back: number;
  advanced: number;
  moved: number;
  move_blocked: number;
  damage_dealt: number;
  damage_taken: number;
}

export interface Summary {
  end: MatchEnd;
  turns: number;
  hp: Pair<number>;
  robots: Pair<RobotSummary>;
}

/** Every number of the game, and the names of action ids and outcome bits (`report.rs`, `rules`). */
export interface Rules {
  arena_width: number;
  start_gap: number;
  max_hp: number;
  max_energy: number;
  energy_regen: number;
  max_turns: number;
  reboot_turns: number;
  reboot_energy: number;
  block_fail_cost: number;
  block_gain: number;
  /** Energy cost by action id. */
  cost: number[];
  /** Damage by action id. */
  damage: number[];
  /** Energy the opponent loses when the action succeeds, by action id. */
  drain: number[];
  fuel_per_turn: number;
  memory_bytes: number;
  stack_limit: number;
  /** Action names by id. */
  actions: string[];
  /** Outcome names by bit. */
  outcomes: string[];
}

export interface HeaderBot {
  name: string;
  sha256: string;
  fuel_multiplier: number;
  language: string;
  memory_multiplier: number;
}

/** The replay header (`ibc_replay::Header`, docs/REPLAY.md), as much of it as the viewer reads. */
export interface Header {
  engine_version: string;
  ruleset_hash: string;
  /** A u64, kept as its decimal text because `JSON.parse` would round it. */
  seed: string;
  bots: Pair<HeaderBot>;
  result: { winner: number | null; score: Pair<number>; ticks: number; finished: boolean };
  redacted: Pair<boolean>;
}
