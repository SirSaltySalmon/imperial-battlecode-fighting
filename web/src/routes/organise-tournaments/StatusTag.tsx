import type { TournamentStatus } from "@/lib/api";
import { Tag, type Tone } from "@/ui";

const TAGS: Record<TournamentStatus, { tone: Tone; label: string }> = {
  draft: { tone: "neutral", label: "Draft" },
  locked: { tone: "warn", label: "Locked" },
  running: { tone: "accent", label: "Running" },
  finished: { tone: "ok", label: "Finished" },
};

/** A tournament's status in one word. */
export function StatusTag({ status }: { status: TournamentStatus }) {
  const t = TAGS[status];
  return <Tag tone={t.tone}>{t.label}</Tag>;
}
