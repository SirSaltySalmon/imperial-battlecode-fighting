// What the submissions page decides, without React: the live version's standing in words, a version's
// validation state, the limits an upload must meet, and the checks made before a file is sent.

import type { Language, ServerConfig, Submission, TeamInfo } from "@/lib/api";
import { formatBytes } from "@/lib/format";
import type { Tone } from "@/ui";

/** `GET submissions` adds how each version fares on the current patch. */
export interface PatchCheck {
  status: "ok" | "invalid" | "unchecked";
  reason: string | null;
  checked_at: string | null;
}

export type Version = Submission & { current_patch_check?: PatchCheck | null };

/** The limits `GET config` may carry; the server is the judge either way. */
export type Limits = Partial<{ max_wasm_bytes: number; uploads_per_hour: number }>;

export const LANGUAGES: { value: Language; label: string }[] = [
  { value: "rust", label: "Rust" },
  { value: "cpp", label: "C++" },
  { value: "python", label: "Python" },
];

/** The server refuses a longer note (`MAX_NOTE_CHARS`). */
export const NOTE_MAX = 200;

export function limitsOf(config: ServerConfig | undefined): Limits {
  const c = (config ?? {}) as Record<string, unknown>;
  const n = (k: string) => (typeof c[k] === "number" && (c[k] as number) > 0 ? (c[k] as number) : undefined);
  return { max_wasm_bytes: n("max_wasm_bytes"), uploads_per_hour: n("uploads_per_hour") };
}

/** "A .wasm module up to 16.0 MiB. 20 uploads per hour." Only the limits that are known. */
export function limitsText(limits: Limits): string {
  const size = limits.max_wasm_bytes ? ` up to ${formatBytes(limits.max_wasm_bytes)}` : "";
  const rate = limits.uploads_per_hour ? ` At most ${limits.uploads_per_hour} uploads per hour, rejected ones included.` : "";
  return `A .wasm module${size}, as ibc build writes it.${rate}`;
}

const WASM_MAGIC = [0x00, 0x61, 0x73, 0x6d];

/** Why this file cannot be a bot module, or `null`. `head` is its first bytes (at least four, if it has them). */
export function checkFile(file: { name: string; size: number }, head: Uint8Array, limits: Limits): string | null {
  if (!/\.wasm$/i.test(file.name)) return `${file.name} is not a .wasm file. Upload the module ibc build writes (.ibc/bot.wasm).`;
  if (file.size === 0) return `${file.name} is empty.`;
  if (limits.max_wasm_bytes && file.size > limits.max_wasm_bytes)
    return `${file.name} is ${formatBytes(file.size)}; the limit is ${formatBytes(limits.max_wasm_bytes)}.`;
  if (head.length < 4 || WASM_MAGIC.some((b, i) => head[i] !== b))
    return `${file.name} is not a WebAssembly module (it does not start with \\0asm).`;
  return null;
}

export function checkNote(note: string): string | null {
  const n = note.trim();
  if ([...n].length > NOTE_MAX) return `At most ${NOTE_MAX} characters.`;
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(n)) return "No line breaks or control characters.";
  return null;
}

/** Newest first; the server's order is not promised. */
export function newestFirst(list: readonly Version[]): Version[] {
  return [...list].sort((x, y) => (x.created_at < y.created_at ? 1 : x.created_at > y.created_at ? -1 : 0));
}

export interface VersionState {
  word: string;
  tone: Tone;
  /** Why it cannot play, when it cannot. */
  reason: string | null;
}

/** A version's state in a word: validating, valid, rejected, or invalid on the current patch. */
export function versionState(v: Version): VersionState {
  if (v.status === "rejected") return { word: "Rejected", tone: "bad", reason: v.reason };
  if (v.status !== "validated") return { word: "Validating", tone: "neutral", reason: null };
  if (v.current_patch_check?.status === "invalid")
    return { word: "Invalid on patch", tone: "bad", reason: v.current_patch_check.reason ?? "it fails validation on the current patch" };
  return { word: "Valid", tone: "ok", reason: null };
}

/** A version may be made live when it validated and the current patch accepts it. */
export function canMakeLive(v: Version): boolean {
  return !v.live && versionState(v).word === "Valid";
}

/** Poll while the server is still validating one. */
export function isValidating(list: readonly Version[] | undefined): boolean {
  return (list ?? []).some((v) => versionState(v).word === "Validating");
}

export interface LiveSummary {
  tone: "ok" | "warn" | "bad";
  title: string;
  /** What it means and what to do. */
  detail: string;
  /** For the invalid states: since when, and until when it still plays. */
  since: string | null;
  until: string | null;
}

/** The team's live version in words, from `GET team`. */
export function liveSummary(t: TeamInfo): LiveSummary {
  if (!t.live_submission)
    return {
      tone: "warn",
      title: "No live version yet",
      detail: "Your team plays no ranked games until a version is live. Upload one and keep “Make it live” ticked.",
      since: null,
      until: null,
    };
  const reason = t.invalid_reason ?? "it fails validation on the current patch";
  if (t.live_status === "grace")
    return {
      tone: "warn",
      title: "Live version invalid on the current patch",
      detail: `${capitalise(reason)}. It keeps playing until the grace period ends; upload a version that validates before then.`,
      since: t.invalid_since,
      until: t.grace_until,
    };
  if (t.live_status === "invalid")
    return {
      tone: "bad",
      title: "Live version invalid: not playing",
      detail: `${capitalise(reason)}. The grace period is over, so ranked pairing leaves your team out until you make a valid version live.`,
      since: t.invalid_since,
      until: t.grace_until,
    };
  return { tone: "ok", title: "Live and valid", detail: "Ranked games, other teams' scrims and tournaments play this version.", since: null, until: null };
}

function capitalise(s: string): string {
  const t = s.trim().replace(/\.$/, "");
  return t.charAt(0).toUpperCase() + t.slice(1);
}

/** The `ibc` command that does what the form does: it builds the bot in release mode, detects the language
 * and uploads the module. */
export function cliCommand(live: boolean, note: string): string {
  const parts = ["ibc submit BOT_DIR"];
  if (live) parts.push("--live");
  const n = note.trim();
  if (n) parts.push(`--note '${n.replace(/'/g, "'\\''")}'`);
  return parts.join(" ");
}
