import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

export type Tone = "neutral" | "accent" | "ok" | "warn" | "bad" | "ember" | "tide";

const tones: Record<Tone, string> = {
  neutral: "bg-wash text-ink-2 border-transparent",
  accent: "bg-accent-soft text-accent-text border-transparent",
  ok: "bg-ok-soft text-ok border-transparent",
  warn: "bg-warn-soft text-warn border-transparent",
  bad: "bg-bad-soft text-bad border-transparent",
  ember: "bg-ember-soft text-ember border-transparent",
  tide: "bg-tide-soft text-tide border-transparent",
};

/**
 * A state in one or two words: "Live", "Provisional", "Sealed", "Validated". Square, small, and always a word:
 * the colour supports the word and never replaces it. `icon` is a 12px glyph for states people scan for.
 */
export function Tag({ tone = "neutral", icon, className, children }: { tone?: Tone; icon?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <span className={cn("inline-flex h-5 shrink-0 items-center gap-1 rounded-sm border px-1.5 text-xs font-medium whitespace-nowrap", tones[tone], className)}>
      {icon}
      {children}
    </span>
  );
}
