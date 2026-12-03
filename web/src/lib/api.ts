// The typed client of the coordinator's `/v1` API, and the contract types the pages use. Calls that more than
// one area needs are methods here; a call only one area makes stays in that area's folder and goes through
// `request`.
//
// Auth is the session cookie (`credentials: "same-origin"`, `X-IBC-CSRF: 1` on every write) or, for
// organisers and development, a bearer token kept for the browser tab. Every failure becomes an `ApiError`
// carrying the server's `{error, message}` and the retry time of a 429.

// ---- contract types ----

export interface User {
  id: string;
  email: string;
  display_name: string;
  is_admin: boolean;
}

/** One member of a team, as `GET me` lists them. */
export interface Member {
  user_id: string;
  display_name: string;
  role: "owner" | "member";
}

export interface TeamRef {
  id: string;
  name: string;
  /** Sent to the team's own members only. */
  join_code?: string | null;
  members?: Member[];
}

/** `GET me` */
export interface MeResponse {
  user: User | null;
  team: TeamRef | null;
}

export interface AuthResponse {
  user: User;
  session_token: string;
}

/** `GET team`: the team's live version and whether the current patch still accepts it. Members and the join
 * code come from `GET me`. */
export interface TeamInfo {
  team_id: string;
  name: string;
  live_submission: string | null;
  /** `ok`, or why the live version cannot play (for example it failed validation against a new patch). */
  live_status: string | null;
  invalid_reason: string | null;
  invalid_since: string | null;
  /** Until when an invalid live version keeps its place before the team stops being scheduled. */
  grace_until: string | null;
}

/** `GET team` with the organisers' token. */
export interface AdminWhoami {
  admin: true;
}

export interface CreateTeamResponse {
  team: TeamRef;
  join_code: string;
}

export type Language = "rust" | "cpp" | "python";

export interface Submission {
  submission_id: string;
  sha256: string;
  size: number;
  language: string;
  fuel_mult: number;
  status: string;
  reason: string | null;
  live: boolean;
  created_at: string;
  note?: string | null;
  /** How the version fared when the current patch re-checked it; absent when it has not been re-checked. */
  current_patch_check?: { status: string; reason: string | null } | null;
}

export interface UploadResponse {
  submission_id: string;
  team_id: string;
  sha256: string;
  status: string;
  live: boolean;
  language: string;
  fuel_mult: number;
}

export interface LadderRow {
  rank: number;
  team_id: string;
  team_name: string;
  rating: number;
  tier: string | null;
  provisional: boolean;
  games: number;
  wins: number;
  losses: number;
  draws: number;
  /** Rated series played. */
  series: number;
}

export interface MatchTeam {
  team_id: string;
  name: string;
}

export type MatchKind = "ranked" | "unranked" | "tournament";

export interface Match {
  match_id: string;
  series_id: string;
  index: number;
  kind: string;
  /** `null` for a game played without a map. */
  map: string | null;
  seed: number;
  bot_a: MatchTeam;
  bot_b: MatchTeam;
  state: string;
  winner: number | null;
  winner_team: string | null;
  outcome: "a" | "b" | "draw" | "unfinished" | null;
  score: [number, number] | null;
  ticks: number | null;
  replay_url: string | null;
  verified: boolean;
  created_at: string;
  finished_at: string | null;
}

export interface MatchPage {
  matches: Match[];
  /** The `before` of the next (older) page, if there may be one. */
  next: string | null;
}

export interface MatchQuery {
  team?: string;
  kind?: MatchKind;
  before?: string;
  limit?: number;
}

export interface SeriesTeam extends MatchTeam {
  submission_id?: string;
}

export interface Series {
  series_id: string;
  kind: string;
  team_a: SeriesTeam;
  team_b: SeriesTeam;
  games: number;
  state: string;
  wins_a: number;
  wins_b: number;
  draws: number;
  note: string | null;
  created_at: string;
  finished_at: string | null;
  /** Whether the series counts for ratings. */
  rated?: boolean;
  matches: Match[];
}

export interface ScrimRequest {
  opponent_team_id: string;
  games: number;
  maps?: string[];
  my_submission_id?: string;
  against_series_id?: string;
  /** Which side the requesting team plays: one side throughout, or swapping each game (the default). */
  sides?: "a" | "b" | "alternate";
}

export interface MapInfo {
  name: string;
  sha256: string;
  in_pool: boolean;
}

/** `GET config`: what kind of ladder the server runs. */
export interface ServerConfig {
  /** `required`: every game is played on a map; `none`: games are played without maps. */
  scenarios: "required" | "none";
  /** The limits the server enforces, so a page can state them before a request is refused. */
  max_wasm_bytes: number;
  uploads_per_hour: number;
  max_scrim_games: number;
  unranked_daily_games: number;
  team_max: number;
}

export type DecidedBy = "games" | "score" | "seed";

/**
 * One pairing of a bracket. The state is derived from revealed results only, so it is the same for the public
 * and for organisers:
 * - `empty`: nobody reaches this pairing (an unneeded bracket reset, or two byes);
 * - `bye`: one team, which advances without playing;
 * - `waiting`: a team is not publicly known yet;
 * - `running`: not held, being played; it is revealed the moment it is decided;
 * - `ready`: held, both teams known, not queued: an organiser may queue it;
 * - `sealed`: held and queued; playing or decided, not revealed: organisers may watch it, then reveal it;
 * - `done`: revealed.
 */
export type PairingState = "empty" | "bye" | "waiting" | "running" | "ready" | "sealed" | "done";

export interface Pairing {
  /** Its place in the bracket, and the `{idx}` of the organisers' queue and reveal calls. */
  idx: number;
  /** In a live round: an organiser queues it and reveals it. */
  held: boolean;
  /** Its result and its games are public. */
  revealed: boolean;
  state: PairingState;
  a: string | null;
  b: string | null;
  a_name: string | null;
  b_name: string | null;
  seed_a: number | null;
  seed_b: number | null;
  /** The result fields are `null` until the pairing is revealed (a bye has its winner at once). */
  winner: string | null;
  /** A drawn game counts half to each side. */
  games_won: [number, number] | null;
  score: [number, number] | null;
  decided_by: DecidedBy | null;
  /** Public view: `null` until revealed. Organiser view: set once queued. */
  series_id: string | null;
  /** Organiser view only (`null` in the public view): its games are done, so it can be watched and revealed. */
  decided: boolean | null;
}

export interface Round {
  /** "Final", "Semi-finals", "Quarter-finals", "Round of 16"; in double elimination "Winners round 1",
   * "Losers round 2", "Grand final", "Grand final reset". */
  name: string;
  stage: "winners" | "losers" | "final";
  /** 1-based within its stage. */
  round: number;
  /** Rounds from the end: 0 decides the champion. A pairing is held when this is below `live_rounds`. */
  from_end: number;
  pairings: Pairing[];
}

export type TournamentStatus = "draft" | "locked" | "running" | "finished";

export type TournamentField =
  | { kind: "all" }
  | { kind: "top"; n: number }
  | { kind: "list"; team_ids: string[] };

export interface TournamentSummary {
  id: string;
  name: string;
  format: "single" | "double";
  /** `finished` means the champion is public. */
  status: TournamentStatus;
  field: TournamentField;
  /** The champion's team id; `null` until finished. */
  winner: string | null;
  /** Games per pairing. */
  games: number;
  /** How many rounds, counted from the end, are held for the organisers to queue and reveal. 0: none. */
  live_rounds: number;
  /** In the list only: how many teams entered. */
  entrants?: number;
  created_at: string;
  locked_at: string | null;
  started_at: string | null;
  finished_at: string | null;
}

/** `GET tournaments` */
export interface TournamentList {
  tournaments: TournamentSummary[];
  /** While a tournament has ranked play paused. */
  ranked_paused_until: string | null;
}

export interface Entrant {
  seed: number;
  team_id: string;
  name: string;
  rating: number | null;
  provisional: boolean;
  /** Organiser view only: the version locked in for the tournament. */
  submission_id?: string;
}

export interface Tournament extends Omit<TournamentSummary, "entrants"> {
  /** Which view the server gave this caller. Both are spoiler-free; organisers also get `series_id` and
   * `decided` on sealed pairings. */
  view: "public" | "organiser";
  maps: string[];
  map_count: number;
  entrants: Entrant[];
  /** Teams left out when the field was locked (a sanction, no valid version), with the reason. */
  excluded: { team_id: string; name: string; reason: string }[];
  /** Empty before the tournament starts. */
  rounds: Round[];
  ranked_paused_until: string | null;
}

export interface TournamentCreate {
  name: string;
  format: "single" | "double";
  field: TournamentField;
  /** Where games are played on maps: an odd number of them, one game each. */
  maps?: string[];
  /** Where games are played without maps: an odd number of games per pairing. */
  games?: number;
  live_rounds?: number;
}

/** `GET patch`: the engine and ruleset every match is played on. */
export interface PatchInfo {
  patch: { engine: string; ruleset_hash: string; wasmtime: string } | null;
  draining_jobs: number;
  invalid_grace_secs: number;
  teams_in_grace: number;
  teams_invalid: number;
}

export type ModerationAction = "suspend" | "ban" | "unban";

export interface ModerationRequest {
  reason: string;
  until?: string;
}

export interface DeviceApproveResponse {
  approved?: boolean;
}

export interface Distribution {
  version: string;
  patch: string | null;
  /** The participant archives (`ibc` and the viewer), one per platform. */
  artifacts: { target: string; file: string; url: string; sha256: string }[];
}

// ---- errors ----

export class ApiError extends Error {
  constructor(
    readonly status: number,
    /** The server's `error` code, or `""` when the answer had no API error body. */
    readonly code: string,
    message: string,
    /** Seconds to wait before retrying (429 only). */
    readonly retryAfter: number | null,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

/** `Retry-After` as seconds: a number of seconds or an HTTP date. */
export function parseRetryAfter(header: string | null, now = Date.now()): number | null {
  if (header === null || header.trim() === "") return null;
  const secs = Number(header.trim());
  if (Number.isFinite(secs)) return Math.max(0, Math.ceil(secs));
  const at = Date.parse(header);
  return Number.isNaN(at) ? null : Math.max(0, Math.ceil((at - now) / 1000));
}

/** The `ApiError` for a failed response, from its status, `Retry-After` header and body text. */
export function toApiError(status: number, retryAfterHeader: string | null, bodyText: string): ApiError {
  let code = "";
  let message = "";
  let retry = parseRetryAfter(retryAfterHeader);
  try {
    const body: unknown = JSON.parse(bodyText);
    if (body && typeof body === "object") {
      const b = body as Record<string, unknown>;
      if (typeof b.error === "string") code = b.error;
      if (typeof b.message === "string") message = b.message;
      if (retry === null && typeof b.retry_after === "number") retry = Math.max(0, Math.ceil(b.retry_after));
    }
  } catch {
    // Not the API's JSON (a proxy page, an empty 404): keep the status line.
  }
  if (message === "") message = code !== "" ? code : `HTTP ${status}`;
  return new ApiError(status, code, message, status === 429 ? retry : null);
}

// ---- client ----

export type Method = "GET" | "POST" | "PUT" | "DELETE";

export interface RequestOptions {
  query?: Record<string, string | number | boolean | undefined | null>;
  json?: unknown;
  body?: Blob | ArrayBuffer | Uint8Array;
  contentType?: string;
}

export interface ClientOptions {
  /** Prefix of every path; `/v1` by default (same origin). */
  base?: string;
  fetch?: typeof fetch;
  /** The bearer token to send, if the tab signed in with one. */
  token?: () => string | null;
}

/** `/v1/<path>?<query>`, skipping empty query values. */
export function buildUrl(base: string, path: string, query?: RequestOptions["query"]): string {
  const url = `${base}/${path.replace(/^\/+/, "")}`;
  if (!query) return url;
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) {
    if (v !== undefined && v !== null && v !== "") params.set(k, String(v));
  }
  const qs = params.toString();
  return qs ? `${url}?${qs}` : url;
}

export class Api {
  private readonly base: string;
  private readonly doFetch: typeof fetch;
  private readonly token: () => string | null;

  constructor(opts: ClientOptions = {}) {
    this.base = opts.base ?? "/v1";
    this.doFetch = opts.fetch ?? ((input, init) => fetch(input, init));
    this.token = opts.token ?? (() => null);
  }

  get hasToken(): boolean {
    return this.token() !== null;
  }

  async request<T>(method: Method, path: string, opts: RequestOptions = {}): Promise<T> {
    const headers: Record<string, string> = { Accept: "application/json" };
    if (method !== "GET") headers["X-IBC-CSRF"] = "1";
    const token = this.token();
    if (token) headers.Authorization = `Bearer ${token}`;
    let body: BodyInit | undefined;
    if (opts.json !== undefined) {
      headers["Content-Type"] = "application/json";
      body = JSON.stringify(opts.json);
    } else if (opts.body !== undefined) {
      headers["Content-Type"] = opts.contentType ?? "application/octet-stream";
      body = opts.body as BodyInit;
    }
    const res = await this.doFetch(buildUrl(this.base, path, opts.query), {
      method,
      headers,
      body,
      credentials: "same-origin",
    });
    const text = await res.text();
    if (!res.ok) throw toApiError(res.status, res.headers.get("Retry-After"), text);
    if (text === "") return undefined as T;
    try {
      return JSON.parse(text) as T;
    } catch {
      throw new ApiError(res.status, "bad_response", `the server answered ${path} with something that is not JSON`, null);
    }
  }

  // auth
  me(): Promise<MeResponse> {
    return this.request("GET", "me");
  }
  register(email: string, password: string, display_name: string): Promise<AuthResponse> {
    return this.request("POST", "auth/register", { json: { email, password, display_name } });
  }
  login(email: string, password: string): Promise<AuthResponse> {
    return this.request("POST", "auth/login", { json: { email, password } });
  }
  logout(): Promise<void> {
    return this.request("POST", "auth/logout");
  }
  approveDevice(user_code: string): Promise<DeviceApproveResponse> {
    return this.request("POST", "auth/device/approve", { json: { user_code } });
  }

  // teams
  team(): Promise<TeamInfo | AdminWhoami> {
    return this.request("GET", "team");
  }
  createTeam(name: string): Promise<CreateTeamResponse> {
    return this.request("POST", "teams", { json: { name } });
  }
  joinTeam(join_code: string): Promise<{ team: TeamRef }> {
    return this.request("POST", "teams/join", { json: { join_code } });
  }
  /** A new join code; the old one stops working. */
  rotateJoinCode(): Promise<{ team_id: string; join_code: string }> {
    return this.request("POST", "teams/join-code/rotate");
  }
  /** A new team token, shown this once; the old one stops working. */
  regenerateTeamToken(): Promise<{ team_id: string; name: string; token: string }> {
    return this.request("POST", "team/token");
  }
  leaveTeam(): Promise<unknown> {
    return this.request("POST", "teams/leave");
  }

  // submissions
  async submissions(): Promise<Submission[]> {
    return (await this.request<{ submissions: Submission[] }>("GET", "submissions")).submissions;
  }
  upload(wasm: Blob, language: Language, live: boolean, note?: string): Promise<UploadResponse> {
    return this.request("POST", "submissions", {
      query: { language, live, note: note?.trim() || undefined },
      body: wasm,
      contentType: "application/wasm",
    });
  }
  setLive(submissionId: string): Promise<unknown> {
    return this.request("POST", `submissions/${encodeURIComponent(submissionId)}/live`);
  }

  // league
  ladder(): Promise<LadderRow[]> {
    return this.request("GET", "ladder");
  }
  matches(q: MatchQuery = {}): Promise<MatchPage> {
    return this.request("GET", "matches", { query: { ...q } });
  }
  match(id: string): Promise<Match> {
    return this.request("GET", `matches/${encodeURIComponent(id)}`);
  }
  series(id: string): Promise<Series> {
    return this.request("GET", `series/${encodeURIComponent(id)}`);
  }
  scrim(req: ScrimRequest): Promise<Partial<Series>> {
    return this.request("POST", "scrims", { json: req });
  }
  async maps(): Promise<MapInfo[]> {
    return (await this.request<{ maps: MapInfo[] }>("GET", "maps")).maps;
  }
  config(): Promise<ServerConfig> {
    return this.request("GET", "config");
  }

  patch(): Promise<PatchInfo> {
    return this.request("GET", "patch");
  }

  // tournaments
  tournaments(): Promise<TournamentList> {
    return this.request("GET", "tournaments");
  }
  tournament(id: string): Promise<Tournament> {
    return this.request("GET", `tournaments/${encodeURIComponent(id)}`);
  }
  createTournament(t: TournamentCreate): Promise<Tournament> {
    return this.request("POST", "admin/tournaments", { json: t });
  }
  tournamentAction(id: string, action: "lock" | "start" | "resume-ranked"): Promise<Tournament> {
    return this.request("POST", `admin/tournaments/${encodeURIComponent(id)}/${action}`);
  }
  /** While the tournament is a draft or locked. */
  setLiveRounds(id: string, live_rounds: number): Promise<Tournament> {
    return this.request("POST", `admin/tournaments/${encodeURIComponent(id)}/live-rounds`, { json: { live_rounds } });
  }
  /** Queue a held pairing whose state is `ready`. */
  queuePairing(id: string, idx: number): Promise<Tournament> {
    return this.request("POST", `admin/tournaments/${encodeURIComponent(id)}/pairings/${idx}/queue`);
  }
  /** Make a sealed, decided pairing public. `already_revealed` (409) means another organiser got there first. */
  revealPairing(id: string, idx: number): Promise<Tournament> {
    return this.request("POST", `admin/tournaments/${encodeURIComponent(id)}/pairings/${idx}/reveal`);
  }

  // moderation
  adminOverview(): Promise<Record<string, unknown>> {
    return this.request("GET", "admin/overview");
  }
  async adminFlags(): Promise<Record<string, unknown>[]> {
    return (await this.request<{ flags: Record<string, unknown>[] }>("GET", "admin/flags")).flags;
  }
  async adminAudit(): Promise<Record<string, unknown>[]> {
    return (await this.request<{ entries: Record<string, unknown>[] }>("GET", "admin/audit")).entries;
  }
  moderate(teamId: string, action: ModerationAction, req: ModerationRequest): Promise<unknown> {
    return this.request("POST", `admin/teams/${encodeURIComponent(teamId)}/${action}`, { json: req });
  }

  distribution(): Promise<Distribution> {
    return this.request("GET", "distribution");
  }
}
