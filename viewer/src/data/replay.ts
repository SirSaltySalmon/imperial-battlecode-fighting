// A loaded match: what the rest of the viewer reads. Built once from the engine's output; nothing here
// knows about React or the page.

import { makeCodes, type Codes } from "./codes";
import { fetchEngine, type Simulated } from "./engine";
import { readHeader } from "./ibcr";
import { parseRecords, type Records } from "./records";
import type { Frame, Header, Pair, Rules, Summary, TurnRecord } from "./types";

export interface Replay {
  header: Header;
  /** `frames[t]` is the state before turn t; the last frame is the end of the match. */
  frames: Frame[];
  /** `turns[t]` is turn t as played (the `last` of frame t + 1). */
  turns: TurnRecord[];
  summary: Summary;
  rules: Rules;
  codes: Codes;
  records: Records;
  names: Pair<string>;
}

/** Assemble a `Replay` from the engine's output. Throws if the frames are not one per turn, in order. */
export function buildReplay(sim: Simulated): Replay {
  if (sim.frames.length === 0) throw new Error("the engine produced no frames");
  const turns: TurnRecord[] = [];
  for (let i = 1; i < sim.frames.length; i++) {
    const last = sim.frames[i].last;
    if (!last || last.turn !== i - 1) throw new Error(`frame ${i} does not carry turn ${i - 1}`);
    turns.push(last);
  }
  return {
    header: sim.header,
    frames: sim.frames,
    turns,
    summary: sim.summary,
    rules: sim.rules,
    codes: makeCodes(sim.rules),
    records: parseRecords(sim.recordsJson),
    names: [sim.header.bots[0].name, sim.header.bots[1].name],
  };
}

/** Open replay bytes with the engine build the header asks for, fetched relative to `base`. */
export async function openReplay(bytes: Uint8Array, base: string): Promise<Replay> {
  const header = await readHeader(bytes);
  const engine = await fetchEngine(header.engine_version, base);
  return buildReplay(engine.load(bytes));
}

/** Fetch replay bytes from a URL (absolute, or relative to `base`). */
export async function fetchReplayBytes(url: string, base: string): Promise<Uint8Array> {
  const res = await fetch(new URL(url, base));
  if (!res.ok) {
    const detail = (await res.text().catch(() => "")).trim();
    throw new Error(`could not fetch ${url}: ${res.status} ${res.statusText}${detail ? ` (${detail})` : ""}`);
  }
  return new Uint8Array(await res.arrayBuffer());
}
