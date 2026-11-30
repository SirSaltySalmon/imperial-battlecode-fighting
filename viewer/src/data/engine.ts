// The engine module (`ibc_engine_wasm.wasm`, no imports; `game/engine-wasm/src/lib.rs`).
//
// One build per engine version lives at `engine/<engine_version>.wasm` next to the page; `engine/index.json`
// lists what is shipped. A replay is always opened with the build its header names, because loading
// re-simulates the match and checks every state hash.

import { parseHeaderJson } from "./ibcr";
import type { Frame, Header, Rules, Summary } from "./types";

interface EngineExports {
  memory: WebAssembly.Memory;
  ibc_alloc(len: number): number;
  ibc_free(ptr: number, len: number): void;
  ibc_load(ptr: number, len: number): number;
  ibc_frame_count(): number;
  ibc_frame_ptr(i: number): number;
  ibc_frame_len(i: number): number;
  ibc_header_ptr(): number;
  ibc_header_len(): number;
  ibc_summary_ptr(): number;
  ibc_summary_len(): number;
  ibc_records_ptr(): number;
  ibc_records_len(): number;
  ibc_rules_ptr(): number;
  ibc_rules_len(): number;
  ibc_error_ptr(): number;
  ibc_error_len(): number;
  ibc_version_ptr(): number;
  ibc_version_len(): number;
}

/** Everything the engine says about one replay, parsed. */
export interface Simulated {
  header: Header;
  /** The start, then one frame per turn played. */
  frames: Frame[];
  summary: Summary;
  rules: Rules;
  /** `ibc_replay::records_json`, unparsed (see `records.ts`). */
  recordsJson: string;
}

const utf8 = new TextDecoder();

export class Engine {
  private readonly x: EngineExports;
  /** Set when a load trapped; `fetchEngine` then instantiates a fresh module. */
  trapped = false;

  constructor(instance: WebAssembly.Instance) {
    this.x = instance.exports as unknown as EngineExports;
  }

  static async instantiate(bytes: BufferSource): Promise<Engine> {
    const { instance } = await WebAssembly.instantiate(bytes, {});
    return new Engine(instance);
  }

  private str(ptr: number, len: number): string {
    // The buffer is looked up on every read: it is replaced whenever the module's memory grows.
    return len === 0 ? "" : utf8.decode(new Uint8Array(this.x.memory.buffer, ptr, len));
  }

  version(): string {
    return this.str(this.x.ibc_version_ptr(), this.x.ibc_version_len());
  }

  /** Re-simulate a replay and read everything back. Throws the engine's message if it rejects the file. */
  load(bytes: Uint8Array): Simulated {
    const ptr = this.x.ibc_alloc(bytes.length);
    new Uint8Array(this.x.memory.buffer, ptr, bytes.length).set(bytes);
    let rc: number;
    try {
      rc = this.x.ibc_load(ptr, bytes.length);
    } catch (e) {
      // A trap leaves the module's state unusable (its loader is still borrowed): never use it again.
      this.trapped = true;
      throw new Error(`the engine crashed on this replay (${(e as Error).message})`);
    }
    this.x.ibc_free(ptr, bytes.length);
    if (rc !== 0) {
      throw new Error(this.str(this.x.ibc_error_ptr(), this.x.ibc_error_len()) || "the engine rejected the replay");
    }
    const frames: Frame[] = [];
    const count = this.x.ibc_frame_count();
    for (let i = 0; i < count; i++) {
      frames.push(JSON.parse(this.str(this.x.ibc_frame_ptr(i), this.x.ibc_frame_len(i))) as Frame);
    }
    return {
      header: parseHeaderJson(this.str(this.x.ibc_header_ptr(), this.x.ibc_header_len())),
      frames,
      summary: JSON.parse(this.str(this.x.ibc_summary_ptr(), this.x.ibc_summary_len())) as Summary,
      rules: JSON.parse(this.str(this.x.ibc_rules_ptr(), this.x.ibc_rules_len())) as Rules,
      recordsJson: this.str(this.x.ibc_records_ptr(), this.x.ibc_records_len()),
    };
  }
}

/** The versions an engine file may be named after; `scripts/copy-engine.mjs` checks the same pattern. */
export const VERSION_PATTERN = /^[0-9A-Za-z][0-9A-Za-z.+-]*$/;

/** Engine versions become file names, so only plain version characters are let through. */
export function engineFile(version: string): string {
  if (!VERSION_PATTERN.test(version)) {
    throw new Error(`replay names an invalid engine version ${JSON.stringify(version)}`);
  }
  return `engine/${version}.wasm`;
}

const engines = new Map<string, Promise<Engine>>();

/** Fetch and instantiate the engine build for `version`, once per page (again after a load trapped). */
export async function fetchEngine(version: string, base: string): Promise<Engine> {
  const cached = engines.get(version);
  if (cached) {
    const engine = await cached.catch(() => null);
    if (engine && !engine.trapped) return engine;
  }
  const p = fetchEngineUncached(version, base);
  engines.set(version, p);
  p.catch(() => engines.delete(version));
  return p;
}

async function fetchEngineUncached(version: string, base: string): Promise<Engine> {
  const file = engineFile(version);
  let res: Response;
  try {
    res = await fetch(new URL(file, base));
  } catch (e) {
    throw new Error(`could not fetch ${file}: ${(e as Error).message}`);
  }
  // Static hosts with an SPA fallback answer a missing file with index.html and status 200.
  const missing = res.status === 404 || (res.ok && (res.headers.get("content-type") ?? "").includes("text/html"));
  if (missing) {
    const shipped = await shippedVersions(base);
    throw new Error(
      `this viewer has no engine build for version ${version}` +
        (shipped.length ? ` (it ships ${shipped.join(", ")})` : " (it ships none: run `npm run engine`)"),
    );
  }
  if (!res.ok) throw new Error(`could not fetch ${file}: ${res.status} ${res.statusText}`);
  // Not `instantiateStreaming`: that needs `application/wasm`, which not every static host sends.
  return Engine.instantiate(await res.arrayBuffer());
}

async function shippedVersions(base: string): Promise<string[]> {
  try {
    const res = await fetch(new URL("engine/index.json", base));
    const json = (await res.json()) as { versions?: unknown };
    return Array.isArray(json.versions) ? json.versions.map(String) : [];
  } catch {
    return [];
  }
}
