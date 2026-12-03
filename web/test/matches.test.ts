import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { Match } from "@/lib/api";
import {
  exactSeed,
  gameResultText,
  gameStateText,
  listedState,
  scoreFromGames,
  needsPolling,
  neighbours,
  newerPage,
  olderPage,
  playedBy,
  readParams,
  seriesPage,
  seriesResultText,
  withFilter,
  writeParams,
} from "@/routes/matches/lib";
import { fetchMatch } from "@/routes/matches/queries";

const kinds = JSON.parse(readFileSync(new URL("./fixtures/matches/kinds.json", import.meta.url), "utf8"));
const listed: Match[] = kinds["GET /v1/matches"].body.matches;

function game(series: string, index: number, over: Partial<Match> = {}): Match {
  return {
    match_id: `${series}-${index}`,
    series_id: series,
    index,
    kind: "ranked",
    map: null,
    seed: 1,
    bot_a: { team_id: "ta", name: "alpha" },
    bot_b: { team_id: "tb", name: "beta" },
    state: "done",
    winner: 0,
    winner_team: "ta",
    outcome: "a",
    score: [10, 0],
    ticks: 50,
    replay_url: null,
    verified: true,
    created_at: "2026-12-03T03:00:00Z",
    finished_at: "2026-12-03T03:00:00Z",
    ...over,
  };
}

describe("seriesPage", () => {
  it("holds back a series the page cut, and pages from the game before it", () => {
    // Newest first: s2 whole (2, 1, 0), then the newest two games of s1.
    const page = { matches: [game("s2", 2), game("s2", 1), game("s2", 0), game("s1", 2), game("s1", 1)], next: "s1-1" };
    const out = seriesPage(page);
    expect(out.series.map((s) => s.series_id)).toEqual(["s2"]);
    expect(out.next).toBe("s2-0");
    expect(out.series[0]!.partial).toBe(false);
  });

  it("keeps the last series when the API says there is no more", () => {
    const out = seriesPage({ matches: [game("s2", 0), game("s1", 1), game("s1", 0)], next: null });
    expect(out.series.map((s) => s.series_id)).toEqual(["s2", "s1"]);
    expect(out.next).toBeNull();
  });

  it("keeps a page that is one series, and marks it partial when its first games are missing", () => {
    const out = seriesPage({ matches: [game("s1", 4), game("s1", 3)], next: "s1-3" });
    expect(out.next).toBe("s1-3");
    expect(out.series[0]!.partial).toBe(true);
    expect(out.series[0]!.wins_a + out.series[0]!.wins_b).toBe(2);
  });

  it("marks the fixture's tail-only series partial and no other", () => {
    const out = seriesPage({ matches: listed, next: null });
    expect(out.series.filter((s) => s.partial).map((s) => s.series_id)).toEqual(["smockpart00001"]);
  });
});

describe("words", () => {
  it("names job states as the glossary does", () => {
    expect(["queued", "leased", "done", "dead"].map(gameStateText)).toEqual(["Queued", "Running", "Finished", "Failed"]);
  });

  it("says who won a game, and nothing about a game still running", () => {
    expect(gameResultText(game("s", 0, { outcome: "b" }))).toBe("beta won");
    expect(gameResultText(game("s", 0, { outcome: "draw" }))).toBe("Draw");
    expect(gameResultText(game("s", 0, { state: "leased", outcome: null }))).toBe("Running");
  });

  it("says a series' result from the winner's side", () => {
    const base = { team_a: { name: "alpha" }, team_b: { name: "beta" }, draws: 0 };
    expect(seriesResultText({ ...base, state: "done", wins_a: 1, wins_b: 2 })).toBe("beta won 2–1");
    expect(seriesResultText({ ...base, state: "done", wins_a: 1, wins_b: 1, draws: 1 })).toBe("Drawn 1–1, 1 draw");
    expect(seriesResultText({ ...base, state: "running", wins_a: 1, wins_b: 0 })).toBe("1–0 so far");
    expect(seriesResultText({ ...base, state: "void", wins_a: 0, wins_b: 0 })).toBe("No result");
  });
});

describe("series state and score from games", () => {
  it("does not fail a series for one game that could not be run", () => {
    expect(listedState([game("s", 0), game("s", 1, { state: "dead" })])).toBe("done");
    expect(listedState([game("s", 0, { state: "dead" }), game("s", 1, { state: "dead" })])).toBe("dead");
    expect(listedState([game("s", 0), game("s", 1, { state: "leased" })])).toBe("leased");
  });

  it("counts a running series' wins per team, across swapped sides", () => {
    const swapped = { bot_a: { team_id: "tb", name: "beta" }, bot_b: { team_id: "ta", name: "alpha" } };
    const games = [game("s", 0), game("s", 1, { ...swapped, outcome: "b" }), game("s", 2, { outcome: "draw" }), game("s", 3, { state: "queued", outcome: null })];
    expect(scoreFromGames("ta", games)).toEqual({ wins_a: 2, wins_b: 0, draws: 1 });
    expect(scoreFromGames("tb", games)).toEqual({ wins_a: 0, wins_b: 2, draws: 1 });
  });
});

describe("polling", () => {
  it("asks again only while a game is queued or being played", () => {
    expect(needsPolling([{ state: "done" }, { state: "dead" }])).toBe(false);
    expect(needsPolling([{ state: "done" }, { state: "queued" }])).toBe(true);
    expect(needsPolling([{ state: "leased" }])).toBe(true);
  });
});

describe("the list's address", () => {
  it("reads only known kinds", () => {
    expect(readParams(new URLSearchParams("kind=ranked")).kind).toBe("ranked");
    expect(readParams(new URLSearchParams("kind=bogus")).kind).toBeNull();
  });

  it("goes older and back newer through the trail, to the newest page", () => {
    let p = readParams(new URLSearchParams("team=ta"));
    p = olderPage(p, "c1");
    p = olderPage(p, "c2");
    expect(writeParams(p).toString()).toBe("team=ta&before=c2&newer=%7E%2Cc1");
    const back = newerPage(readParams(writeParams(p)))!;
    expect(back.before).toBe("c1");
    const first = newerPage(back)!;
    expect(first.before).toBeNull();
    expect(writeParams(first).toString()).toBe("team=ta");
    expect(newerPage(first)).toBeNull();
  });

  it("sends a shared link without a trail to the newest page", () => {
    expect(newerPage(readParams(new URLSearchParams("before=c9")))!.before).toBeNull();
  });

  it("starts again from the newest page when a filter changes", () => {
    const p = olderPage(readParams(new URLSearchParams()), "c1");
    expect(writeParams(withFilter(p, { kind: "tournament" })).toString()).toBe("kind=tournament");
  });
});

describe("one game", () => {
  it("reads the 64-bit seed exactly, where JSON.parse rounds it", () => {
    const text = '{"bot_a":{},"seed":8848082675324670623,"summary":{"seed":8848082675324670623}}';
    expect(String(JSON.parse(text).seed)).not.toBe("8848082675324670623");
    expect(exactSeed(text)).toBe("8848082675324670623");
  });

  it("fetches a match with its exact seed and the tab's token, and quotes the server on an error", async () => {
    const calls: [string, RequestInit | undefined][] = [];
    const ok = (async (url: string, init?: RequestInit) => {
      calls.push([url, init]);
      return new Response('{"match_id":"m-1","seed":18446744073709551615,"state":"done"}', { status: 200 });
    }) as typeof fetch;
    const m = await fetchMatch("m-1", ok, "ibt_x");
    expect(m.seedText).toBe("18446744073709551615");
    expect(calls[0]![0]).toBe("/v1/matches/m-1");
    expect((calls[0]![1]!.headers as Record<string, string>).Authorization).toBe("Bearer ibt_x");

    const missing = (async () => new Response('{"error":"not_found","message":"no match \\"x\\""}', { status: 404 })) as typeof fetch;
    await expect(fetchMatch("x", missing, null)).rejects.toMatchObject({ status: 404, message: 'no match "x"' });
  });

  it("finds the games either side, whatever order they come in", () => {
    const games = [game("s", 2), game("s", 0), game("s", 1)];
    expect(neighbours(games, 1)).toMatchObject({ prev: { index: 0 }, next: { index: 2 } });
    expect(neighbours(games, 0).prev).toBeNull();
    expect(neighbours(games, 7)).toEqual({ prev: null, next: null });
  });

  it("offers a team's own logs only to a team that played", () => {
    expect(playedBy(game("s", 0), "tb")).toBe(true);
    expect(playedBy(game("s", 0), "tc")).toBe(false);
    expect(playedBy(game("s", 0), null)).toBe(false);
  });
});
