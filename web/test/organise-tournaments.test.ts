import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ApiError, type Match, type Series, type Tournament, type TournamentSummary } from "@/lib/api";
import {
  automaticProgress,
  fieldText,
  heldInPlayOrder,
  isAlreadyRevealed,
  liveRoundsLabel,
  liveRoundsMeaning,
  nextReady,
  nextStepText,
  pairingAction,
  pairingLabel,
  points,
  rankedPaused,
  refusalText,
  singleRounds,
} from "@/routes/organise-tournaments/logic";
import { acceptViewerMessage, loadShow, saveShow, scoreByTeam } from "@/routes/organise-tournaments/watch-state";

function fixture<T>(file: string, key: string): T {
  const all = JSON.parse(readFileSync(new URL(`./fixtures/tournaments/${file}`, import.meta.url), "utf8")) as Record<string, { body: T }>;
  return all[key]!.body;
}

const single = fixture<Tournament>("single8-live2.running.organiser.json", "GET /v1/tournaments/tn0000000000000001");
const series = fixture<Series>("single8-live2.running.organiser.json", "GET /v1/series/s00000000000000a1");
const double = fixture<Tournament>("double4-live1.running.organiser.json", "GET /v1/tournaments/tn0000000000000003");
const RAM = "tb11cac007703";
const GYRO = "tbd007e1fff5d";

describe("live rounds", () => {
  it("names presets and custom numbers", () => {
    expect(liveRoundsLabel(0)).toBe("Play everything automatically");
    expect(liveRoundsLabel(2)).toBe("Hold from the semi-finals");
    expect(liveRoundsLabel(5)).toBe("Hold the last 5 rounds");
  });

  it("says what is held in each format", () => {
    expect(liveRoundsMeaning("single", 0)).toMatch(/public at once/);
    expect(liveRoundsMeaning("single", 1)).toMatch(/^The final waits/);
    expect(liveRoundsMeaning("single", 2)).toMatch(/^The semi-finals and the final wait/);
    expect(liveRoundsMeaning("single", 4)).toMatch(/round of 16/);
    expect(liveRoundsMeaning("double", 1)).toMatch(/^The grand final and its reset/);
    expect(liveRoundsMeaning("double", 2)).toMatch(/losers final/);
    expect(liveRoundsMeaning("double", 3)).toMatch(/last 4 teams/);
    expect(liveRoundsMeaning("double", 5)).toMatch(/last 8 teams/);
  });

  it("says when every round of a single bracket is held", () => {
    expect(singleRounds(8)).toBe(3);
    expect(singleRounds(6)).toBe(3);
    expect(singleRounds(2)).toBe(1);
    expect(liveRoundsMeaning("single", 3, 8)).toMatch(/Every round is held/);
    expect(liveRoundsMeaning("single", 2, 8)).not.toMatch(/Every round/);
  });
});

describe("next step", () => {
  const base = { live_rounds: 2 } as TournamentSummary;
  it("follows the status", () => {
    expect(nextStepText({ ...base, status: "draft" }, null)).toBe("Lock entrants");
    expect(nextStepText({ ...base, status: "locked" }, null)).toBe("Start");
    expect(nextStepText({ ...base, status: "running" }, null)).toBe("Run the live rounds");
    expect(nextStepText({ ...base, status: "running", live_rounds: 0 }, null)).toBe("Plays by itself");
  });
  it("offers to resume ranked play only while it is paused", () => {
    const now = Date.parse("2026-12-03T03:00:00Z");
    expect(nextStepText({ ...base, status: "finished" }, "2026-12-03T04:00:00Z", now)).toBe("Resume ranked play");
    expect(nextStepText({ ...base, status: "finished" }, "2026-12-03T02:00:00Z", now)).toBe("Nothing left to do");
    expect(rankedPaused(null)).toBe(false);
  });
  it("describes the field", () => {
    expect(fieldText({ kind: "top", n: 8 })).toBe("The top 8 of the ladder");
    expect(fieldText({ kind: "list", team_ids: ["a", "b", "c"] })).toBe("3 chosen teams");
  });
});

describe("held pairings", () => {
  it("labels pairings within their round", () => {
    expect(pairingLabel({ name: "Semi-finals", pairings: [{}, {}] as never }, 1)).toBe("Semi-final 2");
    expect(pairingLabel({ name: "Final", pairings: [{}] as never }, 0)).toBe("Final");
    expect(pairingLabel({ name: "Winners round 1", pairings: [{}, {}] as never }, 0)).toBe("Winners round 1, pairing 1");
  });

  it("lists held pairings in play order with their one action", () => {
    const held = heldInPlayOrder(single);
    expect(held.map((p) => [p.label, p.pairing.idx, pairingAction(p.pairing)])).toEqual([
      ["Semi-final 1", 4, "watch"],
      ["Semi-final 2", 5, "queue"],
      ["Final", 6, "none"],
    ]);
    expect(held[2]!.waitingFor).toBe("Semi-finals");
  });

  it("knows a sealed pairing still playing", () => {
    expect(pairingAction({ state: "sealed", decided: false })).toBe("playing");
    expect(pairingAction({ state: "done", decided: true })).toBe("result");
  });

  it("puts the grand final before its reset, which waits for it", () => {
    const held = heldInPlayOrder(double);
    expect(held.map((p) => p.label)).toEqual(["Grand final", "Grand final reset"]);
    expect(held[1]!.waitingFor).toBe("Grand final");
  });

  it("counts the automatic rounds", () => {
    expect(automaticProgress(single)).toEqual([{ name: "Quarter-finals", total: 4, decided: 4, playing: 0 }]);
  });

  it("finds the next pairing to queue", () => {
    expect(nextReady(single)?.label).toBe("Semi-final 2");
    expect(nextReady(single, 5)).toBeNull();
  });
});

describe("refusals", () => {
  it("turns each code into a sentence with the server's words", () => {
    const e = new ApiError(409, "no_patch", "no patch is set", null);
    expect(refusalText(e)).toMatch(/^The server has no patch.*\(no patch is set\)$/);
    expect(refusalText(new ApiError(500, "", "HTTP 500", null))).toBe("HTTP 500");
    expect(isAlreadyRevealed(new ApiError(409, "already_revealed", "x", null))).toBe(true);
    expect(isAlreadyRevealed(new ApiError(409, "not_decided", "x", null))).toBe(false);
  });
});

describe("the show", () => {
  const games = [...series.matches].sort((a, b) => a.index - b.index);

  it("counts only ended games, by team, across side swaps", () => {
    expect(scoreByTeam(games, new Set()).size).toBe(0);
    // Game 1: ram on side B wins.
    const one = scoreByTeam(games, new Set([games[0]!.match_id]));
    expect(one.get(RAM)).toBe(1);
    expect(one.get(GYRO)).toBeUndefined();
    // Games 1 and 2: ram won on side B, then on side A.
    const two = scoreByTeam(games, new Set([games[0]!.match_id, games[1]!.match_id]));
    expect(two.get(RAM)).toBe(2);
  });

  it("gives a draw half to each team", () => {
    const draw = { ...games[0]!, outcome: "draw" } as Match;
    const s = scoreByTeam([draw], new Set([draw.match_id]));
    expect(s.get(RAM)).toBe(0.5);
    expect(s.get(GYRO)).toBe(0.5);
    expect(points(1.5)).toBe("1.5");
    expect(points(2)).toBe("2");
  });

  it("accepts only the framed viewer's messages about the framed replay", () => {
    const win = {};
    const expect_ = { origin: "http://x", source: win, replay: "/v1/matches/m/replay" };
    const ok = { origin: "http://x", source: win, data: { source: "ibc-viewer", type: "ended", replay: "/v1/matches/m/replay" } };
    expect(acceptViewerMessage(ok, expect_)).toEqual({ type: "ended", replay: "/v1/matches/m/replay", message: undefined });
    expect(acceptViewerMessage({ ...ok, origin: "http://evil" }, expect_)).toBeNull();
    expect(acceptViewerMessage({ ...ok, source: {} }, expect_)).toBeNull();
    expect(acceptViewerMessage({ ...ok, source: null }, { ...expect_, source: null })).toBeNull();
    expect(acceptViewerMessage({ ...ok, data: { ...ok.data, source: "other" } }, expect_)).toBeNull();
    expect(acceptViewerMessage({ ...ok, data: { ...ok.data, replay: "/v1/matches/old/replay" } }, expect_)).toBeNull();
    expect(acceptViewerMessage({ ...ok, data: { ...ok.data, type: "result" } }, expect_)).toBeNull();
    expect(acceptViewerMessage({ ...ok, data: "ended" }, expect_)).toBeNull();
    expect(acceptViewerMessage({ ...ok, data: { ...ok.data, type: "error", message: "bad" } }, expect_)?.message).toBe("bad");
  });

  it("keeps the show across a reload, limited to this series", () => {
    const mem = new Map<string, string>();
    const storage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) };
    expect(loadShow(storage, "s1", games)).toEqual({ game: 0, ended: [] });
    saveShow(storage, "s1", { game: 1, ended: [games[0]!.match_id, "other"] });
    expect(loadShow(storage, "s1", games)).toEqual({ game: 1, ended: [games[0]!.match_id] });
    mem.set("ibc-watch:s1", "{not json");
    expect(loadShow(storage, "s1", games)).toEqual({ game: 0, ended: [] });
    mem.set("ibc-watch:s1", JSON.stringify({ game: 99, ended: [] }));
    expect(loadShow(storage, "s1", games).game).toBe(2);
    expect(loadShow(null, "s1", games)).toEqual({ game: 0, ended: [] });
  });
});
