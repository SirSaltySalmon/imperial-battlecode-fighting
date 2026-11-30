// The `.ibcr` container, read just far enough to learn which engine build a replay needs (docs/REPLAY.md):
//
//   "IBCR" | u32 LE format version | raw DEFLATE( header JSON line '\n' body )
//
// The body (inputs and state hashes) is only understood by the engine module.

import type { Header } from "./types";

export const MAGIC = "IBCR";
/** The one format this viewer reads. */
export const FORMAT_VERSION = 3;

/** The raw deflate stream after the 8-byte prefix, once the prefix is checked. */
export function deflatedPayload(bytes: Uint8Array): Uint8Array {
  if (bytes.length < 8 || String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]) !== MAGIC) {
    throw new Error("not an .ibcr replay (bad magic)");
  }
  const version = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(4, true);
  if (version !== FORMAT_VERSION) {
    throw new Error(`unsupported replay format version ${version} (this viewer reads ${FORMAT_VERSION})`);
  }
  return bytes.subarray(8);
}

/**
 * Parse header JSON (the first payload line, or the engine's `ibc_header_*` string). `seed` is a u64, which
 * `JSON.parse` would round, so it is kept as its decimal text.
 */
export function parseHeaderJson(text: string): Header {
  let raw: Record<string, unknown>;
  try {
    raw = JSON.parse(text);
  } catch (e) {
    throw new Error(`replay header is invalid: ${(e as Error).message}`);
  }
  if (typeof raw !== "object" || raw === null || typeof raw.engine_version !== "string") {
    throw new Error("replay header is invalid: no engine_version");
  }
  if (!Array.isArray(raw.bots) || raw.bots.length !== 2) throw new Error("replay header is invalid: no bots");
  // A quote inside a JSON string is written `\"`, so this cannot match inside a bot name or the rules text.
  const seed = /(?:^\{|,)"seed":(\d+)/.exec(text);
  return { ...(raw as unknown as Header), seed: seed ? seed[1] : String(raw.seed ?? "0") };
}

/**
 * Inflate only until the header line is complete: the engine decodes the whole file again when it loads it.
 */
export async function readHeader(bytes: Uint8Array): Promise<Header> {
  const deflated = deflatedPayload(bytes);
  const stream = new Blob([deflated as BlobPart]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let line: Uint8Array | null = null;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      const nl = value.indexOf(10);
      if (nl >= 0) {
        chunks.push(value.subarray(0, nl));
        line = concat(chunks);
        break;
      }
      chunks.push(value);
    }
  } catch (e) {
    throw new Error(`replay is corrupt (inflate: ${(e as Error).message})`);
  } finally {
    reader.cancel().catch(() => {});
  }
  if (!line) throw new Error("replay is corrupt (no header line)");
  return parseHeaderJson(new TextDecoder().decode(line));
}

function concat(chunks: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}
