// The replay folder `ibc view --replays DIR` offers (`apps/cli/src/view_library.rs`). A host without one
// (the coordinator, a static host) answers 404, and the page simply has no menu.

export interface LibraryEntry {
  /** Path below the folder, with `/` separators. */
  path: string;
  bots: [string, string];
  map: string;
  score: [number, number];
  /** 0 or 1, null for a draw or unfinished. */
  winner: number | null;
  ticks: number;
  finished: boolean;
}

const LIST_URL = "replays/index.json";

/** The replays on offer, or none when the server has no folder. */
export async function fetchLibrary(base: string): Promise<LibraryEntry[]> {
  try {
    const res = await fetch(new URL(LIST_URL, base));
    if (!res.ok) return [];
    const list: unknown = await res.json();
    return Array.isArray(list) ? (list as LibraryEntry[]) : [];
  } catch {
    return [];
  }
}

/** What goes in `?replay=`: relative, so it works wherever the viewer is hosted. */
export function entryUrl(e: LibraryEntry): string {
  return "replays/" + e.path.split("/").map(encodeURIComponent).join("/");
}

/** "random 90-72 idle, 200 turns · runs/r1/replay.ibcr" */
export function entryLabel(e: LibraryEntry): string {
  const result = e.finished ? `${e.score[0]}-${e.score[1]}` : "unfinished";
  return `${e.bots[0]} ${result} ${e.bots[1]}, ${e.ticks} turns · ${e.path}`;
}

/** Index of the entry the page has open, given its `replay` parameter; -1 if none. */
export function currentIndex(list: LibraryEntry[], replayParam: string | null): number {
  if (!replayParam) return -1;
  const wanted = replayParam.replace(/^\.?\//, "");
  return list.findIndex((e) => entryUrl(e) === wanted || "replays/" + e.path === wanted);
}
