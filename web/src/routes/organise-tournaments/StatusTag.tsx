import type { TournamentStatus } from "@/lib/api";
import { Tag, type Tone } from "@/ui";

// The same tones as the public tournament pages (tournaments/text.ts): green is "running" everywhere.
const TAGS: Record<TournamentStatus, { tone: Tone; label: string }> = {
  draft: { tone: "neutral", label: "Draft" },
  locked: { tone: "neutral", label: "Locked" },
  running: { tone: "ok", label: "Running" },
  finished: { tone: "neutral", label: "Finished" },
};

/** A tournament's status in one word. */
export function StatusTag({ status }: { status: TournamentStatus }) {
  const t = TAGS[status];
  return <Tag tone={t.tone}>{t.label}</Tag>;
}
