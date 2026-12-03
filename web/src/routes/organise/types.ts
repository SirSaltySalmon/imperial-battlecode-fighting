// The organisers' API as the coordinator answers it (platform/coordinator/src/api/{moderation,manage}.rs and
// the db functions they call). `lib/api.ts` types these loosely; they belong there once a second area reads
// them.

/** `GET /v1/admin/overview`. `queue` holds only classes with queued or leased jobs. */
export interface AdminOverview {
  queue: QueueRow[];
  workers: { live: number; live_cores: number; quarantined: number; total: number };
  /** Finished jobs. */
  games: { last_hour: number; last_day: number };
  /** Mean wall time of a game in the last hour (else the last day); null without data. */
  mean_core_seconds_per_game: number | null;
  dead_letter: number;
  teams: { total: number; with_live_submission: number; sanctioned: number };
  uploads_last_hour: number;
  /** Every `settings` key containing "pause", plus `ranked_scheduler` ("every 20 s" or "off"). */
  pause: Record<string, string>;
  limits: {
    uploads_per_hour: number;
    api_per_minute: number;
    public_per_minute: number;
    submissions_kept: number;
    max_wasm_bytes: number;
  };
}

export type JobClass = "tournament" | "ranked" | "unranked" | "bench";

export interface QueueRow {
  class: JobClass;
  state: "queued" | "leased";
  jobs: number;
  /** Since the oldest of them was queued. */
  oldest_age_secs: number;
}

export type FlagKind = "upload_burst" | "duplicate_wasm" | "rejected_upload" | "failing_live_submission" | "worker_quarantined";

/** One entry of `GET /v1/admin/flags`: computed on each call, forgotten once it no longer holds. */
export interface Flag {
  kind: FlagKind;
  team: string | null;
  team_name: string | null;
  worker: string | null;
  detail: string;
  first_seen: string;
}

export type SanctionKind = "suspended" | "banned";

/** One entry of `GET /v1/admin/sanctions`, newest first; expired suspensions stay with `active: false`. */
export interface Sanction {
  team_id: string;
  name: string;
  kind: SanctionKind;
  reason: string;
  until: string | null;
  since: string;
  active: boolean;
}

/** `POST /v1/admin/teams/{team}/suspend` and `/ban`. */
export interface SanctionResult {
  team_id: string;
  name: string;
  kind: SanctionKind;
  reason: string;
  until: string | null;
}

/** `POST /v1/admin/teams/{team}/unban`. `lifted` is false when there was nothing to lift. */
export interface LiftResult {
  team_id: string;
  name: string;
  lifted: boolean;
}

/** `POST /v1/admin/users/{user}/ban` and `/unban`. */
export interface UserBanResult {
  user: { id: string; email: string; display_name: string; is_admin: boolean };
  banned: boolean;
}

/** One entry of `GET /v1/admin/teams`, by name. */
export interface AdminTeam {
  team_id: string;
  name: string;
  created_at: string;
  live_submission: string | null;
  live_sha256: string | null;
}

/** One entry of `GET /v1/admin/audit`, newest first. Only writes made with the organisers' token. */
export interface AuditEntry {
  seq: number;
  at: string;
  actor: string;
  /** "<METHOD> <path?query>". */
  action: string;
  /** The response's HTTP status. */
  status: number;
  /** The request's JSON body, `{bytes: n}` when over 16 KiB or not JSON, null when empty. */
  payload: unknown;
}

/** One entry of `GET /v1/admin/workers`, most recently seen first. */
export interface Worker {
  worker_id: string;
  name: string;
  labels: string[];
  cores: number;
  trusted: boolean;
  quarantined: boolean;
  quarantine_reason: string | null;
  created_at: string;
  last_seen: string | null;
  /** Heard from within the coordinator's liveness window. */
  live: boolean;
  /** Jobs it holds a lease on now. */
  leased_jobs: number;
}

export type JobState = "queued" | "leased" | "done" | "dead";

/** `GET /v1/admin/jobs/{id}` and the entries of `GET /v1/admin/dead`. */
export interface Job {
  job_id: string;
  kind: string;
  class: JobClass;
  key: string;
  state: JobState;
  attempts: number;
  worker_id: string | null;
  lease_expires_at: string | null;
  verified: boolean;
  error: string | null;
  /** The worker's result, as it sent it. */
  result: unknown;
  spec: JobSpec | null;
  created_at: string;
  finished_at: string | null;
  /** For a verify job: the job it re-runs. */
  verifies: string | null;
  timeouts: number;
}

/** What a job plays (`JobSpec` in platform/coordinator/src/model.rs). */
export interface JobSpec {
  patch: { engine: string; ruleset_hash: string; wasmtime: string };
  bot_a: BotRef;
  bot_b: BotRef;
  /** Absent for a game played without a map. */
  map?: { sha256: string };
  seed: number;
  max_ticks?: number;
}

export interface BotRef {
  sha256: string;
  language?: string;
  fuel_mult?: number;
}
