// What the console decides, as pure functions: what needs an organiser, how flags rank, how the audit log
// filters. The pages only draw what these return.

import type { Tone } from "@/ui";
import type { TeamAction, TeamActionResult } from "./data";
import type { AdminOverview, AuditEntry, Flag, FlagKind, JobClass, QueueRow, Sanction, Worker } from "./types";

/** A queue whose oldest job has waited this long is backed up: workers are not keeping up. */
export const BACKED_UP_SECS = 120;

export interface Attention {
  /** Stable, for React keys and tests. */
  id: string;
  tone: "bad" | "warn";
  title: string;
  detail: string;
  /** Where to act on it. */
  to: string;
  action: string;
}

const CLASS_ORDER: JobClass[] = ["tournament", "ranked", "unranked", "bench"];

export interface QueueLine {
  class: JobClass;
  queued: number;
  running: number;
  /** Of the queued jobs; null when none are queued. */
  oldestQueuedSecs: number | null;
}

/** The queue as one line per class (in priority order), queued and leased side by side. */
export function queueLines(rows: readonly QueueRow[]): QueueLine[] {
  const by = new Map<JobClass, QueueLine>();
  for (const r of rows) {
    const line = by.get(r.class) ?? { class: r.class, queued: 0, running: 0, oldestQueuedSecs: null };
    if (r.state === "queued") {
      line.queued += r.jobs;
      line.oldestQueuedSecs = Math.max(line.oldestQueuedSecs ?? 0, r.oldest_age_secs);
    } else {
      line.running += r.jobs;
    }
    by.set(r.class, line);
  }
  return [...by.values()].sort((a, b) => CLASS_ORDER.indexOf(a.class) - CLASS_ORDER.indexOf(b.class));
}

export function queueTotals(rows: readonly QueueRow[]): { queued: number; running: number; oldestQueuedSecs: number | null } {
  let queued = 0;
  let running = 0;
  let oldest: number | null = null;
  for (const l of queueLines(rows)) {
    queued += l.queued;
    running += l.running;
    if (l.oldestQueuedSecs !== null) oldest = Math.max(oldest ?? 0, l.oldestQueuedSecs);
  }
  return { queued, running, oldestQueuedSecs: oldest };
}

function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** "45 s", "3 min", "2 h 5 min": how long something has waited. */
export function waitText(secs: number): string {
  if (secs < 60) return `${secs} s`;
  const min = Math.floor(secs / 60);
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  return min % 60 === 0 ? `${h} h` : `${h} h ${min % 60} min`;
}

/**
 * What needs an organiser now, worst first. Empty when the platform is healthy. `flags` is null while the
 * flags have not loaded (or failed): then they are not counted, rather than counted as none.
 */
export function attention(o: AdminOverview, flags: readonly Flag[] | null): Attention[] {
  const out: Attention[] = [];
  const totals = queueTotals(o.queue);
  if (o.workers.live === 0) {
    out.push({
      id: "no-workers",
      tone: "bad",
      title: "No worker is connected",
      detail:
        totals.queued > 0
          ? `Nothing is being played: ${plural(totals.queued, "job")} wait in the queue. Start a worker, or check why the workers stopped calling in.`
          : "Nothing will be played until a worker calls in. Start one, or check why the workers stopped.",
      to: "/organise/workers",
      action: "See workers",
    });
  }
  if (o.dead_letter > 0) {
    out.push({
      id: "dead",
      tone: "bad",
      title: `${plural(o.dead_letter, "dead job")}`,
      detail: "These games failed every attempt and will not be retried on their own. Read the error, then requeue or leave them.",
      to: "/organise/workers#dead",
      action: "See dead jobs",
    });
  }
  for (const l of queueLines(o.queue)) {
    if (l.oldestQueuedSecs !== null && l.oldestQueuedSecs >= BACKED_UP_SECS) {
      out.push({
        id: `backed-up-${l.class}`,
        tone: l.class === "tournament" ? "bad" : "warn",
        title: `The ${l.class} queue is backed up`,
        detail: `${plural(l.queued, "job")} queued; the oldest has waited ${waitText(l.oldestQueuedSecs)}. ${plural(o.workers.live, "worker")} with ${plural(o.workers.live_cores, "core")} are live.`,
        to: "/organise/workers",
        action: "See the queue",
      });
    }
  }
  if (o.workers.quarantined > 0) {
    out.push({
      id: "quarantined",
      tone: "warn",
      title: `${plural(o.workers.quarantined, "worker")} quarantined`,
      detail: "A quarantined worker gets no jobs. Its reason is on the workers page.",
      to: "/organise/workers",
      action: "See workers",
    });
  }
  if (flags && flags.length > 0) {
    out.push({
      id: "flags",
      tone: "warn",
      title: `${plural(flags.length, "open flag")}`,
      detail: flagSummary(flags),
      to: "/organise/flags",
      action: "See flags",
    });
  }
  return out.sort((a, b) => (a.tone === b.tone ? 0 : a.tone === "bad" ? -1 : 1));
}

/** "2 duplicate modules, 1 rejected upload". */
export function flagSummary(flags: readonly Flag[]): string {
  const counts = new Map<FlagKind, number>();
  for (const f of flags) counts.set(f.kind, (counts.get(f.kind) ?? 0) + 1);
  return [...counts.entries()]
    .sort((a, b) => FLAG_INFO[a[0]].rank - FLAG_INFO[b[0]].rank)
    .map(([k, n]) => `${n} ${n === 1 ? FLAG_INFO[k].one : FLAG_INFO[k].many}`)
    .join(", ");
}

export interface FlagInfo {
  label: string;
  tone: Tone;
  /** Lower is more severe. */
  rank: number;
  /** What raised it, in one line. */
  meaning: string;
  one: string;
  many: string;
}

export const FLAG_INFO: Record<FlagKind, FlagInfo> = {
  failing_live_submission: {
    label: "Failing live version",
    tone: "bad",
    rank: 0,
    meaning: "Games of this team's live version were dead-lettered in the last 24 h.",
    one: "failing live version",
    many: "failing live versions",
  },
  worker_quarantined: {
    label: "Worker quarantined",
    tone: "bad",
    rank: 1,
    meaning: "The worker gets no jobs until it is released.",
    one: "quarantined worker",
    many: "quarantined workers",
  },
  duplicate_wasm: {
    label: "Duplicate module",
    tone: "warn",
    rank: 2,
    meaning: "The same validated module was uploaded by more than one team.",
    one: "duplicate module",
    many: "duplicate modules",
  },
  upload_burst: {
    label: "Upload burst",
    tone: "warn",
    rank: 3,
    meaning: "More uploads in the last hour than the flag threshold.",
    one: "upload burst",
    many: "upload bursts",
  },
  rejected_upload: {
    label: "Rejected upload",
    tone: "neutral",
    rank: 4,
    meaning: "The team's newest upload failed validation; it plays an older version, or none.",
    one: "rejected upload",
    many: "rejected uploads",
  },
};

/** An unknown kind (a newer server) still gets a row. */
export function flagInfo(kind: string): FlagInfo {
  return FLAG_INFO[kind as FlagKind] ?? { label: kind.replace(/_/g, " "), tone: "neutral", rank: 9, meaning: "", one: kind, many: kind };
}

/** Most severe first, then most recent. */
export function sortFlags(flags: readonly Flag[]): Flag[] {
  return [...flags].sort((a, b) => flagInfo(a.kind).rank - flagInfo(b.kind).rank || Date.parse(b.first_seen) - Date.parse(a.first_seen));
}

// ---- sanctions ----

/** The sanction in force on a team, if any. */
export function activeSanction(sanctions: readonly Sanction[], teamId: string): Sanction | null {
  return sanctions.find((s) => s.team_id === teamId && s.active) ?? null;
}

/**
 * What puts a team back as it was before `outcome`, given the sanction in force before it. Null when nothing
 * can: a lift that lifted nothing, or a sanction that would have ended by `now` anyway (a suspension whose end
 * has passed cannot be put back, and its absence is already the state it would be in).
 */
export function undoAction(outcome: { kind: TeamActionResult["kind"]; lifted?: boolean }, before: Sanction | null, team: string, now: number): TeamAction | null {
  const restorable = before && (before.until === null || Date.parse(before.until) > now) ? before : null;
  if (outcome.kind === "lift") {
    if (!outcome.lifted || !restorable) return null;
  } else if (!restorable) {
    return { kind: "lift", team, reason: "undo" };
  }
  if (restorable.kind === "banned") return { kind: "ban", team, reason: restorable.reason };
  return { kind: "suspend", team, reason: restorable.reason, until: restorable.until ?? undefined };
}

/** In force first, then newest. */
export function sortSanctions(sanctions: readonly Sanction[]): Sanction[] {
  return [...sanctions].sort((a, b) => Number(b.active) - Number(a.active) || Date.parse(b.since) - Date.parse(a.since));
}

export function sanctionTag(s: Pick<Sanction, "kind" | "active">): { label: string; tone: Tone } {
  if (!s.active) return { label: "Expired", tone: "neutral" };
  return s.kind === "banned" ? { label: "Banned", tone: "bad" } : { label: "Suspended", tone: "warn" };
}

/** A team found by what an organiser typed: its exact id, else its name ignoring case. */
export function findTeam<T extends { team_id: string; name: string }>(teams: readonly T[], typed: string): T | null {
  const q = typed.trim();
  if (q === "") return null;
  return teams.find((t) => t.team_id === q) ?? teams.find((t) => t.name.toLowerCase() === q.toLowerCase()) ?? null;
}

/** The `until` field of a suspension: a duration or a UTC date the server reads, or empty for "until lifted". */
export function checkUntil(until: string): string | null {
  const u = until.trim();
  if (u === "") return null;
  if (/^[1-9]\d*[dhm]$/.test(u)) return null;
  if (/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}:\d{2}Z)?$/.test(u)) return null;
  return "Use 7d, 12h, 30m, 2026-12-01 or 2026-12-01T18:00:00Z (UTC), or leave it empty.";
}

export function checkReason(reason: string): string | null {
  const r = reason.trim();
  if (r === "") return "Give a reason. The team sees it.";
  if (r.length > 500) return `Keep it to 500 characters (it is ${r.length}).`;
  return null;
}

// ---- audit ----

export interface ParsedAction {
  method: string;
  path: string;
  /** The path with ids replaced by their parameter: "POST /v1/admin/teams/{team}/ban". For filtering. */
  route: string;
}

const ID_SEGMENTS: [RegExp, string][] = [
  [/^\/v1\/admin\/teams\/[^/]+\//, "/v1/admin/teams/{team}/"],
  [/^\/v1\/admin\/users\/[^/]+\//, "/v1/admin/users/{user}/"],
  [/^\/v1\/admin\/jobs\/[^/]+/, "/v1/admin/jobs/{job}"],
  [/^\/v1\/admin\/workers\/[^/]+\//, "/v1/admin/workers/{worker}/"],
  [/^\/v1\/admin\/maps\/[^/]+/, "/v1/admin/maps/{name}"],
  [/^\/v1\/admin\/tournaments\/[^/]+\/pairings\/[^/]+\//, "/v1/admin/tournaments/{id}/pairings/{idx}/"],
  [/^\/v1\/admin\/tournaments\/[^/]+\//, "/v1/admin/tournaments/{id}/"],
  [/^\/v1\/submissions\/[^/]+\//, "/v1/submissions/{id}/"],
];

export function parseAction(action: string): ParsedAction {
  const space = action.indexOf(" ");
  const method = space < 0 ? action : action.slice(0, space);
  const path = space < 0 ? "" : action.slice(space + 1);
  let bare = path.split("?")[0] ?? "";
  for (const [re, to] of ID_SEGMENTS) {
    if (re.test(bare)) {
      bare = bare.replace(re, to);
      break;
    }
  }
  return { method, path, route: `${method} ${bare}` };
}

/** The ids an organiser would paste elsewhere: the path segment after teams/users/jobs/workers/tournaments. */
export function actionSubject(path: string): string | null {
  const m = /^\/v1\/admin\/(?:teams|users|jobs|workers|tournaments|maps)\/([^/?]+)/.exec(path);
  if (!m?.[1]) return null;
  try {
    return decodeURIComponent(m[1]);
  } catch {
    return m[1];
  }
}

export interface AuditFilter {
  actor: string;
  route: string;
}

export function filterAudit(entries: readonly AuditEntry[], f: AuditFilter): AuditEntry[] {
  return entries.filter((e) => (f.actor === "" || e.actor === f.actor) && (f.route === "" || parseAction(e.action).route === f.route));
}

/** The distinct values of a field, sorted, for a filter's options. */
export function distinct(values: Iterable<string>): string[] {
  return [...new Set(values)].sort();
}

export function statusTone(status: number): Tone {
  if (status >= 500) return "bad";
  if (status >= 400) return "warn";
  return "ok";
}

/** The part of a payload worth a column: its reason, else a short JSON. */
export function payloadSummary(payload: unknown): string {
  if (payload === null || payload === undefined) return "";
  if (typeof payload === "object" && !Array.isArray(payload)) {
    const p = payload as Record<string, unknown>;
    if (typeof p.reason === "string") return p.reason;
  }
  const s = JSON.stringify(payload);
  return s.length > 80 ? `${s.slice(0, 79)}…` : s;
}

// ---- workers ----

export function workerState(w: Pick<Worker, "live" | "quarantined">): { label: string; tone: Tone } {
  if (w.quarantined) return { label: "Quarantined", tone: "bad" };
  return w.live ? { label: "Live", tone: "ok" } : { label: "Gone quiet", tone: "neutral" };
}

/** Live first, then quarantined, then quiet; most recently seen first within each. */
export function sortWorkers(workers: readonly Worker[]): Worker[] {
  const rank = (w: Worker) => (w.quarantined ? 1 : w.live ? 0 : 2);
  return [...workers].sort((a, b) => rank(a) - rank(b) || Date.parse(b.last_seen ?? "") - Date.parse(a.last_seen ?? "") || 0);
}
