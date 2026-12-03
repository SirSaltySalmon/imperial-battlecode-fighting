// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { MemoryRouter } from "react-router";
import { MatchFacts } from "@/routes/matches/MatchFacts";
import type { MatchDetail } from "@/routes/matches/queries";
import { TooltipProvider } from "@/ui/Tooltip";

const m: MatchDetail = {
  match_id: "s1-1",
  series_id: "s1",
  index: 1,
  kind: "ranked",
  map: null,
  seed: 0,
  seedText: "8848082675324670623",
  bot_a: { team_id: "ta", name: "alpha" },
  bot_b: { team_id: "tb", name: "beta" },
  state: "done",
  winner: 1,
  winner_team: "tb",
  outcome: "b",
  score: [0, 50],
  ticks: 28,
  replay_url: "/v1/matches/s1-1/replay",
  verified: true,
  created_at: "2026-12-03T03:00:00Z",
  finished_at: "2026-12-03T03:00:00Z",
  summary: { engine_version: "0.1.0", ruleset_hash: "60e8d8d9d1406ebb", game: { end: "ko", turns: 28 } },
};

afterEach(cleanup);

describe("the facts under the viewer", () => {
  it("keep the result behind a button until asked", () => {
    render(
      <MemoryRouter>
        <TooltipProvider>
          <MatchFacts m={m} gamesInSeries={3} />
        </TooltipProvider>
      </MemoryRouter>,
    );
    expect(screen.queryByText(/beta won/)).toBeNull();
    expect(screen.getByText("8848082675324670623")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Game 2 of 3" }).getAttribute("href")).toBe("/series/s1");
    fireEvent.click(screen.getByRole("button", { name: "Show result" }));
    expect(screen.getByText("beta won")).toBeTruthy();
    expect(screen.getByText(/by knockout/)).toBeTruthy();
  });
});
