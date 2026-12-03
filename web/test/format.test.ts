import { describe, expect, it } from "vitest";
import { ApiError, type Match, type Pairing } from "../src/lib/api";
import {
  cellText,
  checkTournamentGames,
  checkTournamentMaps,
  decidedText,
  errorText,
  formatBytes,
  formatDuration,
  groupSeries,
  isFlagged,
  objectColumns,
  formatAgo,
  liveRoundsText,
  pairingSide,
  pairingStateText,
  shortId,
  viewerUrl,
  resultFor,
  safeUrl,
  scoreText,
  seriesResultFor,
  seriesScoreText,
  splitList,
  tierLabel,
  tournamentFacts,
  viewerHref,
  replayPath,
} from "../src/lib/format";

const match = (over: Partial<Match> = {}): Match => ({
  match_id: "m1",
  series_id: "s1",
  index: 0,
  kind: "ranked",
  map: "arena",
  seed: 1,
  bot_a: { team_id: "a", name: "Alpha" },
  bot_b: { team_id: "b", name: "Beta" },
  state: "done",
  winner: 0,
  winner_team: "a",
  outcome: "a",
  score: [7, 4],
  ticks: 900,
  replay_url: "/v1/matches/m1/replay",
  verified: false,
  created_at: "2026-11-25T10:00:00Z",
  finished_at: "2026-11-25T10:01:00Z",
  ...over,
});

const pairing = (over: Partial<Pairing> = {}): Pairing => ({
  idx: 0,
  held: false,
  revealed: true,
  series_id: "s1",
  decided: null,
  a: "t1",
  b: "t2",
  a_name: "Alpha",
  b_name: "Beta",
  state: "done",
  seed_a: 1,
  seed_b: 8,
  games_won: [1, 1],
  score: [20, 20],
  winner: "t1",
  decided_by: "seed",
  ...over,
});

describe("errors as text", () => {
  it("gives the retry time of a 429", () => {
    expect(errorText(new ApiError(429, "rate_limited", "Too many uploads.", 125))).toBe(
      "Too many uploads. Try again in 3 min.",
    );
    expect(errorText(new ApiError(429, "rate_limited", "slow down", null))).toBe("slow down. Try again later.");
  });
  it("passes other messages through", () => {
    expect(errorText(new ApiError(400, "bad_request", "games must be between 1 and 5", null))).toBe(
      "games must be between 1 and 5",
    );
    expect(errorText(new Error("boom"))).toBe("boom");
  });
});

describe("labels", () => {
  it("shows Provisional before a tier", () => {
    expect(tierLabel({ tier: "Gold", provisional: true })).toBe("Provisional");
    expect(tierLabel({ tier: "Radiant", provisional: false })).toBe("Radiant");
    expect(tierLabel({ tier: null, provisional: false })).toBe("—");
  });
  it("formats durations and sizes", () => {
    expect(formatDuration(45)).toBe("45 s");
    expect(formatDuration(60)).toBe("1 min");
    expect(formatDuration(3600 + 300)).toBe("1 h 5 min");
    expect(formatBytes(2048)).toBe("2.0 KiB");
  });
});

describe("matches", () => {
  it("links the embedded viewer to the same-origin replay", () => {
    const href = viewerHref("m 1");
    expect(href).toBe("/viewer/?replay=%2Fv1%2Fmatches%2Fm%25201%2Freplay");
    expect(new URL(href, "http://x").searchParams.get("replay")).toBe("/v1/matches/m%201/replay");
  });
  it("opens a sealed game in the viewer's live mode", () => {
    const url = new URL(viewerUrl("/v1/matches/m1/replay", { live: true }), "http://x");
    expect(url.searchParams.get("replay")).toBe("/v1/matches/m1/replay");
    expect(url.searchParams.get("live")).toBe("1");
    expect(new URL(viewerUrl("/v1/matches/m1/replay"), "http://x").searchParams.has("live")).toBe(false);
  });
  it("passes the site's theme to the viewer", () => {
    expect(new URL(viewerUrl("/v1/matches/m1/replay", { theme: "light" }), "http://x").searchParams.get("theme")).toBe("light");
    expect(new URL(viewerUrl("/v1/matches/m1/replay"), "http://x").searchParams.has("theme")).toBe(false);
  });
  it("asks for the team view of a match the signed-in team played", () => {
    expect(replayPath("m1", "team")).toBe("/v1/matches/m1/replay?view=team");
    const href = viewerHref("m1", "team");
    expect(new URL(href, "http://x").searchParams.get("replay")).toBe("/v1/matches/m1/replay?view=team");
  });
  it("scores and results", () => {
    expect(scoreText(match())).toBe("7–4");
    expect(scoreText(match({ state: "queued", score: null }))).toBe("queued");
    expect(resultFor(match(), "a")).toBe("won");
    expect(resultFor(match(), "b")).toBe("lost");
    expect(resultFor(match({ outcome: "draw" }), "b")).toBe("draw");
    expect(resultFor(match(), "c")).toBe("");
  });
});

describe("series", () => {
  const swapped = { bot_a: { team_id: "b", name: "Beta" }, bot_b: { team_id: "a", name: "Alpha" } };
  const games = [
    match({ match_id: "m3", series_id: "s1", index: 2, outcome: "a", finished_at: "2026-11-25T10:03:00Z" }),
    match({ match_id: "x1", series_id: "s2", index: 0, state: "running", outcome: null, score: null, finished_at: null }),
    match({ match_id: "m2", series_id: "s1", index: 1, ...swapped, outcome: "a", finished_at: "2026-11-25T10:02:00Z" }),
    match({ match_id: "m1", series_id: "s1", index: 0, outcome: "a" }),
  ];

  it("groups games by series in first-seen order and scores across side swaps", () => {
    const [s1, s2] = groupSeries(games);
    expect(s1!.matches.map((m) => m.index)).toEqual([0, 1, 2]);
    expect([s1!.team_a.team_id, s1!.wins_a, s1!.wins_b]).toEqual(["a", 2, 1]);
    expect(s1!.when).toBe("2026-11-25T10:03:00Z");
    expect(seriesScoreText(s1!)).toBe("2–1");
    expect(seriesResultFor(s1!, "a")).toBe("won");
    expect(seriesResultFor(s1!, "b")).toBe("lost");
    expect(seriesResultFor(s1!, "c")).toBe("");
    expect(s2!.state).toBe("running");
    expect(seriesScoreText(s2!)).toBe("0–0 (running)");
    expect(seriesResultFor(s2!, "a")).toBe("");
  });
  it("counts draws", () => {
    const [s] = groupSeries([match({ outcome: "draw" }), match({ index: 1, outcome: "b" })]);
    expect(seriesScoreText(s!)).toBe("0–1, 1 draw");
  });
  it("is running while a game is played, queued while one waits, and fails only when no game could be run", () => {
    const state = (...states: string[]) => groupSeries(states.map((st, index) => match({ index, state: st })))[0]!.state;
    expect(state("done", "dead")).toBe("done");
    expect(state("dead", "dead")).toBe("dead");
    expect(state("done", "leased")).toBe("running");
    expect(state("queued", "running")).toBe("running");
    // A failed first game does not hide the queued ones after it.
    expect(state("dead", "queued")).toBe("queued");
  });
});

describe("brackets", () => {
  it("flags seed decisions and says how a pairing was decided", () => {
    expect(isFlagged(pairing())).toBe(true);
    expect(isFlagged(pairing({ decided_by: "games" }))).toBe(false);
    expect(decidedText(pairing({ decided_by: "games", games_won: [2, 1] }))).toBe("games 2–1");
    expect(decidedText(pairing({ decided_by: "score", score: [25, 24] }))).toBe("score 25–24");
    expect(decidedText(pairing())).toBe("higher seed (level on games and score)");
    expect(decidedText(pairing({ decided_by: null }))).toBe("");
  });
  it("names sides", () => {
    expect(pairingSide(pairing(), "a")).toBe("Alpha");
    expect(pairingSide(pairing(), "b")).toBe("Beta");
    expect(pairingSide(pairing({ b: null, b_name: null, state: "bye" }), "b")).toBe("Bye");
    expect(pairingSide(pairing({ b: null, b_name: null, state: "waiting" }), "b")).toBe("To be decided");
  });
  it("names every state and the live rounds", () => {
    const states = ["empty", "bye", "waiting", "running", "ready", "sealed", "done"] as const;
    expect(new Set(states.map(pairingStateText)).size).toBe(states.length);
    expect(pairingStateText("sealed")).toBe("Sealed");
    expect(liveRoundsText(0)).toBe("");
    expect(liveRoundsText(1)).toBe("The final");
    expect(liveRoundsText(3)).toBe("The last 3 rounds");
  });
  it("wants an odd map count", () => {
    expect(checkTournamentMaps([])).not.toBeNull();
    expect(checkTournamentMaps(["a", "b"])).toMatch(/odd/);
    expect(checkTournamentMaps(["a", "b", "c"])).toBeNull();
    expect(splitList("a, b ,, c")).toEqual(["a", "b", "c"]);
  });
  it("wants an odd, whole number of games where there are no maps", () => {
    expect(checkTournamentGames(3)).toBeNull();
    expect(checkTournamentGames(1)).toBeNull();
    expect(checkTournamentGames(4)).toMatch(/odd/);
    expect(checkTournamentGames(0)).not.toBeNull();
    expect(checkTournamentGames(2.5)).not.toBeNull();
    expect(checkTournamentGames(Number(""))).not.toBeNull();
  });
  it("describes a tournament, with a maps part only when there are maps", () => {
    const t = { format: "single" as const, games: 3, maps: ["a", "b", "c"] };
    expect(tournamentFacts(t)).toEqual(["Single elimination", "3 games per pairing", "maps: a, b, c"]);
    expect(tournamentFacts({ format: "double", games: 1, maps: [] })).toEqual(["Double elimination", "1 game per pairing"]);
  });
});

describe("times and ids", () => {
  const now = Date.parse("2026-12-03T12:00:00Z");
  it("says how long ago, then the date", () => {
    expect(formatAgo("2026-12-03T11:59:40Z", now)).toBe("just now");
    expect(formatAgo("2026-12-03T11:57:00Z", now)).toBe("3 min ago");
    expect(formatAgo("2026-12-03T09:00:00Z", now)).toBe("3 h ago");
    expect(formatAgo("2026-12-02T10:00:00Z", now)).toBe("yesterday");
    expect(formatAgo("2026-11-30T12:00:00Z", now)).toBe("3 days ago");
    expect(formatAgo("2026-11-01T12:00:00Z", now)).toMatch(/^2026-11-01$/);
    expect(formatAgo(null, now)).toBe("—");
    expect(formatAgo("soon", now)).toBe("soon");
  });
  it("shortens ids", () => {
    expect(shortId("sub4ea33d7ada66")).toBe("sub4ea33");
    expect(shortId("abc")).toBe("abc");
  });
});

describe("generic tables", () => {
  it("collects columns and renders cells", () => {
    expect(objectColumns([{ a: 1 }, { b: 2, a: 3 }])).toEqual(["a", "b"]);
    expect(cellText(null)).toBe("—");
    expect(cellText({ x: 1 })).toBe('{"x":1}');
  });
  it("only links safe URLs", () => {
    expect(safeUrl("/dl/ibc.tar.gz")).toBe("/dl/ibc.tar.gz");
    expect(safeUrl("https://example.org/x")).toBe("https://example.org/x");
    expect(safeUrl("javascript:alert(1)")).toBeNull();
    expect(safeUrl("//evil.example/x")).toBeNull();
  });
});
