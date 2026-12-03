import { describe, expect, it } from "vitest";
import {
  actionSubject,
  attention,
  checkReason,
  checkUntil,
  filterAudit,
  findTeam,
  flagSummary,
  parseAction,
  payloadSummary,
  queueLines,
  queueTotals,
  sortFlags,
  sortSanctions,
  sortWorkers,
  statusTone,
  waitText,
  undoAction,
  workerState,
} from "../src/routes/organise/logic";
import type { AdminOverview, AuditEntry, Flag, Sanction, Worker } from "../src/routes/organise/types";
import trouble from "./fixtures/organise/trouble.json";
import empty from "./fixtures/organise/empty.json";
import noWorkers from "./fixtures/organise/no-workers.json";
import sanctionsFx from "./fixtures/organise/sanctions.json";

const troubled = trouble["GET /v1/admin/overview"].body as AdminOverview;
const healthy = empty["GET /v1/admin/overview"].body as AdminOverview;
const flags = trouble["GET /v1/admin/flags"].body.flags as Flag[];

describe("queue", () => {
  it("puts queued and leased jobs of a class on one line, in priority order", () => {
    expect(queueLines(troubled.queue)).toEqual([
      { class: "tournament", queued: 2, running: 0, oldestQueuedSecs: 95 },
      { class: "ranked", queued: 34, running: 3, oldestQueuedSecs: 410 },
      { class: "unranked", queued: 5, running: 0, oldestQueuedSecs: 61 },
    ]);
    expect(queueTotals(troubled.queue)).toEqual({ queued: 41, running: 3, oldestQueuedSecs: 410 });
    expect(queueTotals([])).toEqual({ queued: 0, running: 0, oldestQueuedSecs: null });
  });

  it("says how long a job waited", () => {
    expect(waitText(45)).toBe("45 s");
    expect(waitText(410)).toBe("6 min");
    expect(waitText(7200)).toBe("2 h");
    expect(waitText(7500)).toBe("2 h 5 min");
  });
});

describe("attention", () => {
  it("is empty when the platform is healthy", () => {
    expect(attention(healthy, [])).toEqual([]);
  });

  it("lists what needs an organiser, worst first", () => {
    const items = attention(troubled, flags);
    expect(items.map((a) => a.id)).toEqual(["dead", "backed-up-ranked", "quarantined", "flags"]);
    expect(items[0]?.tone).toBe("bad");
    expect(items.find((a) => a.id === "flags")?.detail).toBe(
      "1 failing live version, 1 quarantined worker, 1 duplicate module, 1 upload burst, 1 rejected upload",
    );
  });

  it("raises no workers above everything, and does not count flags it has not loaded", () => {
    const o = noWorkers["GET /v1/admin/overview"].body as AdminOverview;
    const items = attention(o, null);
    expect(items.map((a) => a.id)).toEqual(["no-workers"]);
    expect(items[0]?.detail).toContain("12 jobs wait");
  });

  it("calls a backed-up tournament queue bad", () => {
    const o = { ...healthy, queue: [{ class: "tournament", state: "queued", jobs: 1, oldest_age_secs: 300 }] } as AdminOverview;
    expect(attention(o, [])).toMatchObject([{ id: "backed-up-tournament", tone: "bad" }]);
  });
});

describe("flags", () => {
  it("sorts by severity, then newest", () => {
    const extra: Flag = { ...flags[0]!, team: "tx", first_seen: "2026-12-03T15:00:00Z" };
    expect(sortFlags([...flags, extra]).map((f) => f.kind)).toEqual([
      "failing_live_submission",
      "worker_quarantined",
      "duplicate_wasm",
      "duplicate_wasm",
      "upload_burst",
      "rejected_upload",
    ]);
    expect(sortFlags([...flags, extra])[2]?.team).toBe("tx");
  });

  it("counts kinds in words", () => {
    expect(flagSummary([flags[0]!, flags[0]!])).toBe("2 duplicate modules");
  });
});

describe("sanctions", () => {
  const rows = sanctionsFx["GET /v1/admin/sanctions"].body.sanctions as Sanction[];

  it("lists those in force first", () => {
    expect(sortSanctions([...rows].reverse()).map((s) => s.name)).toEqual([rows[0]!.name, "overclock", "latency"]);
  });

  it("finds a team by id or name, ignoring case", () => {
    expect(findTeam(rows, "tc0ffee000001")?.name).toBe("overclock");
    expect(findTeam(rows, "  OverClock ")?.team_id).toBe("tc0ffee000001");
    expect(findTeam(rows, "")).toBeNull();
    expect(findTeam(rows, "nobody")).toBeNull();
  });

  it("checks a reason and an end date as the server would", () => {
    expect(checkReason("  ")).not.toBeNull();
    expect(checkReason("x".repeat(501))).toContain("501");
    expect(checkReason("shared a token")).toBeNull();
    for (const ok of ["", "7d", "12h", "30m", "2026-12-01", "2026-12-01T18:00:00Z"]) expect(checkUntil(ok)).toBeNull();
    for (const bad of ["tomorrow", "0d", "7 d", "2026-12-01 18:00", "-1h"]) expect(checkUntil(bad)).not.toBeNull();
  });
});

describe("audit", () => {
  it("names the route of an action, with ids as parameters", () => {
    expect(parseAction("POST /v1/admin/teams/tab12/ban")).toEqual({ method: "POST", path: "/v1/admin/teams/tab12/ban", route: "POST /v1/admin/teams/{team}/ban" });
    expect(parseAction("POST /v1/admin/jobs/j123/requeue").route).toBe("POST /v1/admin/jobs/{job}/requeue");
    expect(parseAction("POST /v1/admin/tournaments/tn1/pairings/3/reveal").route).toBe("POST /v1/admin/tournaments/{id}/pairings/{idx}/reveal");
    expect(parseAction("POST /v1/admin/teams").route).toBe("POST /v1/admin/teams");
    expect(parseAction("PUT /v1/admin/maps/arena?pool=true").route).toBe("PUT /v1/admin/maps/{name}");
  });

  it("finds the id an organiser would copy", () => {
    expect(actionSubject("/v1/admin/users/a%40b.test/ban")).toBe("a@b.test");
    expect(actionSubject("/v1/admin/teams")).toBeNull();
    expect(actionSubject("/v1/admin/teams/%E0%A4/ban")).toBe("%E0%A4");
  });

  it("filters by actor and route", () => {
    const e = (seq: number, actor: string, action: string): AuditEntry => ({ seq, actor, action, at: "", status: 200, payload: null });
    const all = [e(3, "admin", "POST /v1/admin/teams/a/ban"), e(2, "admin", "POST /v1/admin/teams/b/unban"), e(1, "cli", "POST /v1/admin/teams/c/ban")];
    expect(filterAudit(all, { actor: "", route: "POST /v1/admin/teams/{team}/ban" }).map((x) => x.seq)).toEqual([3, 1]);
    expect(filterAudit(all, { actor: "admin", route: "POST /v1/admin/teams/{team}/ban" }).map((x) => x.seq)).toEqual([3]);
    expect(filterAudit(all, { actor: "", route: "" })).toHaveLength(3);
  });

  it("summarises a body and tones an answer", () => {
    expect(payloadSummary(null)).toBe("");
    expect(payloadSummary({ reason: "shared a token", until: "2h" })).toBe("shared a token");
    expect(payloadSummary({ name: "x".repeat(100) })).toHaveLength(80);
    expect([statusTone(201), statusTone(409), statusTone(500)]).toEqual(["ok", "warn", "bad"]);
  });
});

describe("workers", () => {
  const rows = trouble["GET /v1/admin/workers"].body.workers as Worker[];
  it("puts live workers first, then quarantined, then quiet", () => {
    expect(sortWorkers([...rows].reverse()).map((w) => w.name)).toEqual(["stack-1", "lab-3", rows[2]!.name]);
    expect(rows.map((w) => workerState(w).label)).toEqual(["Live", "Quarantined", "Gone quiet"]);
  });
});

describe("undo", () => {
  const now = Date.parse("2026-12-03T14:00:00Z");
  const susp = (until: string | null): Sanction => ({ team_id: "t1", name: "a", kind: "suspended", reason: "r", until, since: "2026-12-03T13:00:00Z", active: true });
  const ban: Sanction = { ...susp(null), kind: "banned", reason: "cheated" };
  const applied = { kind: "suspend" as const };
  const lifted = { kind: "lift" as const, lifted: true };

  it("lifts a sanction that replaced nothing", () => {
    expect(undoAction(applied, null, "t1", now)).toEqual({ kind: "lift", team: "t1", reason: "undo" });
  });

  it("puts back the ban or suspension it replaced or lifted", () => {
    expect(undoAction(applied, ban, "t1", now)).toEqual({ kind: "ban", team: "t1", reason: "cheated" });
    expect(undoAction(lifted, susp("2026-12-03T18:00:00Z"), "t1", now)).toEqual({ kind: "suspend", team: "t1", reason: "r", until: "2026-12-03T18:00:00Z" });
    expect(undoAction(lifted, susp(null), "t1", now)).toEqual({ kind: "suspend", team: "t1", reason: "r", until: undefined });
  });

  it("does not restore a suspension that would have ended", () => {
    expect(undoAction(lifted, susp("2026-12-03T13:59:00Z"), "t1", now)).toBeNull();
    expect(undoAction(applied, susp("2026-12-03T13:59:00Z"), "t1", now)).toEqual({ kind: "lift", team: "t1", reason: "undo" });
  });

  it("has nothing to undo after a lift that lifted nothing", () => {
    expect(undoAction({ kind: "lift", lifted: false }, null, "t1", now)).toBeNull();
  });
});
