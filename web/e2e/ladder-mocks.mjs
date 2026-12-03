// Mock responses for ladder.shots.mjs that are too long to keep as files: a 200-team ladder and a long-named
// team's series. Built the same way every run and written under out/, so `open({ mocks })` can read them.

import { mkdirSync, writeFileSync } from "node:fs";

const NAMES = ["ram", "siphon", "gyro", "cortex", "piston", "bulwark", "anvil", "lattice", "kestrel", "orbit"];
const SUFFIXES = ["vector", "quill", "harbour", "meridian", "tundra", "cobalt", "flint", "sable", "juniper", "delta"];
const TIERS = ["Radiant", "Immortal", "Ascendant", "Diamond", "Platinum", "Gold", "Silver", "Bronze", "Iron"];

/** Quorum, the captain's team on the local stack, sits 112th. Its id differs per stack: writeMocks takes it. */
const QUORUM = { index: 111, id: "ta33a1e504f4b", name: "Quorum" };
/** The team whose profile is shot with a long name and every kind of series. */
export const LONG_TEAM = "tm00000000004";

const teamId = (i) => `tm${String(i).padStart(11, "0")}`;

function teamName(i) {
  if (i === 4) return "The Quite Extraordinarily Long Team Name";
  if (i === 150) return "w".repeat(40);
  const words = [...NAMES, ...SUFFIXES];
  return `${words[i % 20]}-${Math.floor(i / 20) + 1}`;
}

/** `GET /v1/ladder` with `n` teams in rating order: every 17th rating ties the one above (and shares its
 * rank), every 23rd team from the 8th is provisional, the tiers are nine equal bands. */
export function bigLadder(n = 200, quorumId = QUORUM.id) {
  const rows = [];
  let rating = 2010;
  let rank = 1;
  for (let i = 0; i < n; i++) {
    const tie = i > 0 && i % 17 === 0;
    if (i > 0 && !tie) rating -= 4 + ((i * 7) % 5);
    if (!tie) rank = i + 1;
    const provisional = i % 23 === 7;
    const games = provisional ? 3 + (i % 4) : 30 + ((i * 7) % 40);
    const draws = i % 4 === 0 ? 1 : 0;
    const wins = Math.round((games - draws) * (0.95 - (0.75 * i) / n));
    const quorum = i === QUORUM.index;
    rows.push({
      rank,
      team_id: quorum ? quorumId : teamId(i),
      team_name: quorum ? QUORUM.name : teamName(i),
      rating,
      tier: provisional ? null : TIERS[Math.floor((i * TIERS.length) / n)],
      provisional,
      games,
      series: Math.max(1, Math.floor(games / 3)),
      wins,
      losses: games - draws - wins,
      draws,
    });
  }
  return rows;
}

/** The long-named team's series, newest first: [kind, opponent's ladder index, its games' results from the
 * team's side ("w", "l", "d", or null while it plays)]. The last one is cut by the page's end. */
const SERIES = [
  ["ranked", 30, ["w", "w", null]],
  ["ranked", 43, ["w", "w", "w"]],
  ["unranked", 56, ["l"]],
  ["ranked", 69, ["w", "l", "l"]],
  ["tournament", 82, ["w", "w"]],
  ["ranked", 95, ["w", "l", "d"]],
  ["unranked", 108, ["l", "l", "l"]],
  ["ranked", 121, ["w"]],
];

const NOW = Date.parse("2026-12-03T03:00:00Z");
const iso = (ms) => new Date(ms).toISOString().replace(".000Z", "Z");

/** `GET /v1/ladder` and `GET /v1/matches` for the long-named team's profile. */
export function longTeam() {
  const ladder = bigLadder();
  const team = ladder[4];
  const matches = [];
  SERIES.forEach(([kind, opponent, results], s) => {
    const other = ladder[opponent];
    const seriesId = `se${String(s).padStart(16, "0")}`;
    // Newest game first, as the API lists them.
    for (let g = results.length; g >= 1; g--) {
      const result = results[g - 1];
      const teamIsA = (g + s) % 2 === 1;
      const own = { team_id: team.team_id, name: team.team_name };
      const theirs = { team_id: other.team_id, name: other.team_name };
      const ownWon = result === "w" ? true : result === "l" ? false : null;
      const outcome = result === null ? null : result === "d" ? "draw" : ownWon === teamIsA ? "a" : "b";
      const created = NOW - s * 3 * 3_600_000 - g * 60_000;
      matches.push({
        match_id: `${seriesId}-${g}`,
        series_id: seriesId,
        index: g,
        kind,
        map: null,
        seed: 1000 + g - 1,
        bot_a: teamIsA ? own : theirs,
        bot_b: teamIsA ? theirs : own,
        state: result === null ? "running" : "done",
        winner: null,
        winner_team: null,
        outcome,
        score: outcome === null ? null : outcome === "draw" ? [0, 0] : outcome === "a" ? [50, 0] : [0, 50],
        ticks: 80,
        replay_url: null,
        verified: true,
        created_at: iso(created),
        finished_at: result === null ? null : iso(created + 20_000),
      });
    }
  });
  return { ladder, matches: { matches, next: matches.at(-1).match_id } };
}

/** Write `{ "GET /v1/…": { status, body } }` mock files under out/mocks/ladder/ and return their paths. */
export function writeMocks({ quorumId } = {}) {
  const dir = new URL("../../out/mocks/ladder/", import.meta.url);
  mkdirSync(dir, { recursive: true });
  const write = (name, mock) => {
    const file = new URL(`${name}.json`, dir);
    writeFileSync(file, JSON.stringify(mock));
    return file.pathname;
  };
  const long = longTeam();
  return {
    ladder200: write("ladder-200", { "GET /v1/ladder": { status: 200, body: bigLadder(200, quorumId) } }),
    teamLong: write("team-long", {
      "GET /v1/ladder": { status: 200, body: long.ladder },
      "GET /v1/matches": { status: 200, body: long.matches },
    }),
  };
}
