// The words and tone of each reaction the stage writes over a robot.

import type { Feedback } from "../timeline/pose";

export type Tone = "good" | "bad" | "neutral" | "warn";

export const FEEDBACK_TEXT: Record<Feedback, { text: string; tone: Tone }> = {
  landed: { text: "LANDED", tone: "good" },
  hit: { text: "HIT", tone: "bad" },
  blocked: { text: "BLOCKED", tone: "good" },
  was_blocked: { text: "STOPPED", tone: "bad" },
  whiffed: { text: "WHIFF", tone: "neutral" },
  block_failed: { text: "BLOCK FAILED", tone: "warn" },
  knocked_back: { text: "KNOCKED BACK", tone: "bad" },
  move_blocked: { text: "CAN'T MOVE", tone: "neutral" },
  unaffordable: { text: "NO ENERGY", tone: "warn" },
  rebooting: { text: "REBOOTING", tone: "warn" },
  reboot_start: { text: "OUT OF ENERGY", tone: "warn" },
  ko: { text: "K.O.", tone: "bad" },
};
