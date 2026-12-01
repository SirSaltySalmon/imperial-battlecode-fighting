// Every row of the combat table in docs/RULES.md, with the flags `game/engine/src/resolve.rs` sets for it.

import { describe, expect, it } from "vitest";
import { classify, performed } from "../src/timeline/classify";
import { codes, turn, type Side } from "./helpers";

const hitBy = (damage: number, ...more: string[]): Partial<Side> => ({
  outcomes: ["hit", "knocked_back", ...more],
  damage,
});

function kind(a: Side, b: Side) {
  return classify(turn(a, b), codes);
}

describe("classify: attack", () => {
  it("attack vs attack: both are hit", () => {
    const c = kind(
      { action: "attack", outcomes: ["landed", "hit", "knocked_back"], damage: 10, to: 3 },
      { action: "attack", outcomes: ["landed", "hit", "knocked_back"], damage: 10, to: 6 },
    );
    expect(c).toMatchObject({ kind: "trade", winner: null, clash: true, damage: true });
  });

  it("attack vs block: stopped, the block wins", () => {
    const c = kind({ action: "attack", outcomes: ["was_blocked"] }, { action: "block", outcomes: ["blocked"] });
    expect(c).toMatchObject({ kind: "block", winner: 1, clash: true, damage: false });
  });

  it("attack vs feint: the attack hits", () => {
    const c = kind({ action: "attack", outcomes: ["landed"] }, { action: "feint", ...hitBy(10, "whiffed") });
    expect(c).toMatchObject({ kind: "counter", winner: 0, clash: true });
  });

  it("attack vs idle or a move: the attack hits", () => {
    expect(kind({ action: "attack", outcomes: ["landed"] }, { action: "idle", ...hitBy(10) })).toMatchObject({
      kind: "hit",
      winner: 0,
      clash: false,
    });
    expect(
      kind({ action: "attack", outcomes: ["landed"] }, { action: "back", ...hitBy(10, "move_blocked"), from: 9 }),
    ).toMatchObject({ kind: "hit", winner: 0 });
  });
});

describe("classify: block", () => {
  it("block vs block: both fail", () => {
    const c = kind({ action: "block", outcomes: ["block_failed"] }, { action: "block", outcomes: ["block_failed"] });
    expect(c).toMatchObject({ kind: "whiff", winner: null, clash: false });
  });

  it("block vs feint: the feint hits, the block fails", () => {
    const c = kind({ action: "block", ...hitBy(8, "block_failed") }, { action: "feint", outcomes: ["landed"] });
    expect(c).toMatchObject({ kind: "feint_break", winner: 1, clash: true });
  });

  it("block vs idle or a move: the block fails", () => {
    expect(kind({ action: "block", outcomes: ["block_failed"] }, { action: "idle" })).toMatchObject({ kind: "whiff" });
    expect(kind({ action: "block", outcomes: ["block_failed"] }, { action: "back", outcomes: ["moved"], to: 6 }))
      .toMatchObject({ kind: "whiff" });
  });

  it("a block stops a charged attack like any other", () => {
    const c = kind({ action: "charged_attack", outcomes: ["was_blocked"] }, { action: "block", outcomes: ["blocked"] });
    expect(c).toMatchObject({ kind: "block", winner: 1 });
  });
});

describe("classify: feint", () => {
  it("feint vs feint: nothing", () => {
    const c = kind({ action: "feint", outcomes: ["whiffed"] }, { action: "feint", outcomes: ["whiffed"] });
    expect(c).toMatchObject({ kind: "whiff", winner: null, damage: false });
  });

  it("feint vs idle or a move: nothing", () => {
    expect(kind({ action: "feint", outcomes: ["whiffed"] }, { action: "idle" })).toMatchObject({ kind: "whiff" });
    expect(kind({ action: "feint", outcomes: ["whiffed"] }, { action: "forward", outcomes: ["move_blocked"] }))
      .toMatchObject({ kind: "whiff" });
  });

  it("an attack beats a charged feint like any other", () => {
    const c = kind({ action: "charged_feint", ...hitBy(10, "whiffed") }, { action: "attack", outcomes: ["landed"] });
    expect(c).toMatchObject({ kind: "counter", winner: 1 });
  });

  it("a charged feint breaks a block too", () => {
    const c = kind({ action: "charged_feint", outcomes: ["landed"] }, { action: "block", ...hitBy(15, "block_failed") });
    expect(c).toMatchObject({ kind: "feint_break", winner: 0 });
  });
});

describe("classify: charged", () => {
  it("charged attack vs plain attack: both are hit, the charged one takes the ground", () => {
    const c = kind(
      { action: "charged_attack", outcomes: ["landed", "hit", "advanced"], damage: 10 },
      { action: "attack", ...hitBy(22, "landed") },
    );
    expect(c).toMatchObject({ kind: "charged_win", winner: 0, clash: true, damage: true });
  });

  it("charged feint vs plain feint: the plain feinter is hit", () => {
    const c = kind(
      { action: "feint", ...hitBy(18, "whiffed") },
      { action: "charged_feint", outcomes: ["landed", "advanced"] },
    );
    expect(c).toMatchObject({ kind: "charged_win", winner: 1 });
  });

  it("charged against charged is the same as plain against plain", () => {
    const both = ["landed", "hit", "knocked_back"];
    expect(kind({ action: "charged_attack", outcomes: both }, { action: "charged_attack", outcomes: both }))
      .toMatchObject({ kind: "trade" });
    expect(kind({ action: "charged_feint", outcomes: ["whiffed"] }, { action: "charged_feint", outcomes: ["whiffed"] }))
      .toMatchObject({ kind: "whiff" });
  });

  it("a charged attack on idle is a plain hit", () => {
    expect(kind({ action: "charged_attack", outcomes: ["landed"] }, { action: "idle", ...hitBy(18) })).toMatchObject({
      kind: "hit",
    });
  });
});

describe("classify: range, energy and the end", () => {
  it("out of range, attacks and feints miss and blocks fail", () => {
    const far = { from: 1 };
    expect(kind({ action: "attack", outcomes: ["whiffed"], ...far }, { action: "block", outcomes: ["block_failed"] }))
      .toMatchObject({ kind: "whiff" });
  });

  it("moves and idling are a move turn", () => {
    expect(kind({ action: "forward", outcomes: ["moved"], to: 5, from: 4 }, { action: "idle", from: 7 }))
      .toMatchObject({ kind: "move", winner: null, clash: false, ko: false });
    expect(kind({ action: "idle" }, { action: "idle" })).toMatchObject({ kind: "move" });
  });

  it("an action that did not happen counts as idle", () => {
    // Robot 1 chose a feint it could not pay for: the attack is a plain hit, not a counter.
    const unpaid = turn({ action: "attack", outcomes: ["landed"] }, { action: "feint", ...hitBy(10, "unaffordable") });
    expect(classify(unpaid, codes)).toMatchObject({ kind: "hit" });
    expect(performed(unpaid, 1, codes)).toMatchObject({ family: "idle", name: "feint" });
    // Robot 0 is rebooting: it is hit like an idle robot.
    const rebooting = turn({ action: "block", ...hitBy(10, "rebooting") }, { action: "attack", outcomes: ["landed"] });
    expect(classify(rebooting, codes)).toMatchObject({ kind: "hit", winner: 1 });
  });

  it("flags a reboot start and a knockout", () => {
    const c = kind(
      { action: "charged_attack", outcomes: ["landed", "reboot_start"] },
      { action: "idle", ...hitBy(18, "ko") },
    );
    expect(c).toMatchObject({ kind: "hit", ko: true, rebootStart: true });
  });
});
