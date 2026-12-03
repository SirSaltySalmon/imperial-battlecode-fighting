import { describe, expect, it } from "vitest";
import type { TeamInfo } from "../src/lib/api";
import {
  canMakeLive,
  checkFile,
  checkNote,
  cliCommand,
  isValidating,
  limitsOf,
  limitsText,
  liveSummary,
  newestFirst,
  versionState,
  type Version,
} from "../src/routes/submissions/model";

const MAGIC = new Uint8Array([0x00, 0x61, 0x73, 0x6d]);

function version(over: Partial<Version> = {}): Version {
  return {
    submission_id: "sub0000000001",
    sha256: "ab",
    size: 1000,
    language: "rust",
    fuel_mult: 1,
    status: "validated",
    reason: null,
    live: false,
    created_at: "2026-12-03T10:00:00Z",
    note: null,
    current_patch_check: { status: "ok", reason: null, checked_at: null },
    ...over,
  };
}

function team(over: Partial<TeamInfo> = {}): TeamInfo {
  return {
    team_id: "t1",
    name: "Quorum",
    live_submission: "sub1",
    live_status: "ok",
    invalid_reason: null,
    invalid_since: null,
    grace_until: null,
    ...over,
  };
}

describe("checkFile", () => {
  const none = {};
  it("accepts a .wasm module", () => {
    expect(checkFile({ name: "bot.wasm", size: 10 }, MAGIC, none)).toBeNull();
    expect(checkFile({ name: "BOT.WASM", size: 10 }, MAGIC, none)).toBeNull();
  });
  it("refuses another extension, an empty file, a wrong header", () => {
    expect(checkFile({ name: "notes.txt", size: 10 }, MAGIC, none)).toMatch(/not a \.wasm file/);
    expect(checkFile({ name: "bot.wasm", size: 0 }, new Uint8Array(), none)).toMatch(/empty/);
    expect(checkFile({ name: "bot.wasm", size: 5 }, new TextEncoder().encode("<html"), none)).toMatch(/not a WebAssembly module/);
    expect(checkFile({ name: "bot.wasm", size: 2 }, new Uint8Array([0, 0x61]), none)).toMatch(/not a WebAssembly module/);
  });
  it("refuses a file over the size limit only when the limit is known", () => {
    expect(checkFile({ name: "bot.wasm", size: 2048 }, MAGIC, { max_wasm_bytes: 1024 })).toBe("bot.wasm is 2.0 KiB; the limit is 1.0 KiB.");
    expect(checkFile({ name: "bot.wasm", size: 2048 }, MAGIC, none)).toBeNull();
  });
});

describe("limits", () => {
  it("reads only positive numbers from the config", () => {
    expect(limitsOf({ scenarios: "none" })).toEqual({ max_wasm_bytes: undefined, uploads_per_hour: undefined });
    expect(limitsOf({ scenarios: "none", max_wasm_bytes: 16777216, uploads_per_hour: 0 } as never)).toEqual({
      max_wasm_bytes: 16777216,
      uploads_per_hour: undefined,
    });
  });
  it("says the known ones", () => {
    expect(limitsText({})).toBe("A .wasm module, as ibc build writes it.");
    expect(limitsText({ max_wasm_bytes: 16777216, uploads_per_hour: 20 })).toBe(
      "A .wasm module up to 16.0 MiB, as ibc build writes it. At most 20 uploads per hour, rejected ones included.",
    );
  });
});

describe("checkNote", () => {
  it("allows up to 200 characters on one line", () => {
    expect(checkNote("")).toBeNull();
    expect(checkNote("x".repeat(200))).toBeNull();
    expect(checkNote("x".repeat(201))).toMatch(/200/);
    expect(checkNote("a\nb")).toMatch(/line breaks/);
  });
});

describe("versions", () => {
  it("names each state", () => {
    expect(versionState(version())).toEqual({ word: "Valid", tone: "ok", reason: null });
    expect(versionState(version({ status: "rejected", reason: "bad magic" }))).toEqual({ word: "Rejected", tone: "bad", reason: "bad magic" });
    expect(versionState(version({ status: "pending" })).word).toBe("Validating");
    expect(versionState(version({ current_patch_check: { status: "invalid", reason: "imports x", checked_at: null } }))).toEqual({
      word: "Invalid on patch",
      tone: "bad",
      reason: "imports x",
    });
    expect(versionState(version({ current_patch_check: undefined })).word).toBe("Valid");
  });
  it("offers Make live on valid versions that are not live", () => {
    expect(canMakeLive(version())).toBe(true);
    expect(canMakeLive(version({ live: true }))).toBe(false);
    expect(canMakeLive(version({ status: "rejected" }))).toBe(false);
    expect(canMakeLive(version({ current_patch_check: { status: "invalid", reason: null, checked_at: null } }))).toBe(false);
  });
  it("polls only while one is validating", () => {
    expect(isValidating(undefined)).toBe(false);
    expect(isValidating([version(), version({ status: "rejected" })])).toBe(false);
    expect(isValidating([version(), version({ status: "pending" })])).toBe(true);
  });
  it("sorts newest first", () => {
    const old = version({ submission_id: "a", created_at: "2026-12-01T00:00:00Z" });
    const mid = version({ submission_id: "b", created_at: "2026-12-02T00:00:00Z" });
    const nu = version({ submission_id: "c", created_at: "2026-12-03T00:00:00Z" });
    expect(newestFirst([mid, old, nu]).map((v) => v.submission_id)).toEqual(["c", "b", "a"]);
  });
});

describe("liveSummary", () => {
  it("says each standing of the live version", () => {
    expect(liveSummary(team()).title).toBe("Live and valid");
    expect(liveSummary(team({ live_submission: null, live_status: null })).title).toBe("No live version yet");
    const grace = liveSummary(team({ live_status: "grace", invalid_reason: "imports ibc.old.", invalid_since: "s", grace_until: "u" }));
    expect(grace).toMatchObject({ tone: "warn", since: "s", until: "u" });
    expect(grace.detail).toMatch(/^Imports ibc\.old\. It keeps playing/);
    expect(liveSummary(team({ live_status: "invalid" }))).toMatchObject({ tone: "bad", title: "Live version invalid: not playing" });
  });
});

describe("cliCommand", () => {
  it("mirrors the form", () => {
    expect(cliCommand(false, "")).toBe("ibc submit BOT_DIR");
    expect(cliCommand(true, " parry fix ")).toBe("ibc submit BOT_DIR --live --note 'parry fix'");
    expect(cliCommand(true, "it's")).toBe("ibc submit BOT_DIR --live --note 'it'\\''s'");
  });
});
