// The page: where a replay comes from (`?replay=<url>`, a dropped or picked file, the `ibc view --replays`
// library), its loading and errors, and the viewer once it is open.

import { useCallback, useEffect, useRef, useState } from "react";
import { currentIndex, entryLabel, entryUrl, fetchLibrary, type LibraryEntry } from "../data/library";
import { fetchReplayBytes, openReplay, type Replay } from "../data/replay";
import { TopBar } from "./TopBar";
import { useFileDrop } from "./useFileDrop";
import { Viewer } from "./Viewer";

type State =
  | { kind: "empty" }
  | { kind: "loading"; what: string }
  | { kind: "error"; what: string; message: string }
  | { kind: "ready"; what: string; replay: Replay; id: number };

const base = () => document.baseURI;

function replayParam(): string | null {
  return new URLSearchParams(location.search).get("replay");
}

/** Point `?replay=` at a URL (or remove it for a local file) without reloading. */
function setReplayParam(url: string | null) {
  const params = new URLSearchParams(location.search);
  if (url) params.set("replay", url);
  else params.delete("replay");
  const query = params.toString();
  history.replaceState(null, "", `${location.pathname}${query ? `?${query}` : ""}${location.hash}`);
}

export function App() {
  const [state, setState] = useState<State>({ kind: "empty" });
  const [library, setLibrary] = useState<LibraryEntry[]>([]);
  const [param, setParam] = useState(replayParam);
  const loads = useRef(0);

  const open = useCallback(async (what: string, bytes: () => Promise<Uint8Array>) => {
    // Only the latest request may show its result.
    const id = ++loads.current;
    setState({ kind: "loading", what });
    try {
      const replay = await openReplay(await bytes(), base());
      if (id === loads.current) setState({ kind: "ready", what, replay, id });
    } catch (e) {
      if (id === loads.current) setState({ kind: "error", what, message: (e as Error).message || String(e) });
    }
  }, []);

  const openUrl = useCallback(
    (url: string) => {
      setReplayParam(url);
      setParam(url);
      open(url, () => fetchReplayBytes(url, base()));
    },
    [open],
  );

  const openFile = useCallback(
    (f: File) => {
      setReplayParam(null);
      setParam(null);
      open(f.name, async () => new Uint8Array(await f.arrayBuffer()));
    },
    [open],
  );

  useEffect(() => {
    const url = replayParam();
    if (url) openUrl(url);
    fetchLibrary(base()).then(setLibrary);
  }, [openUrl]);

  const dragging = useFileDrop(openFile);
  const ready = state.kind === "ready" ? state : null;
  const title = ready ? `${ready.replay.names[0]} vs ${ready.replay.names[1]}` : "Duel replay viewer";
  useEffect(() => {
    document.title = ready ? `${title} · Duel replay` : title;
  }, [ready, title]);

  return (
    <div className="app">
      <TopBar
        title={title}
        source={ready?.what ?? null}
        library={library}
        current={currentIndex(library, param)}
        onPick={(e) => openUrl(entryUrl(e))}
        onFile={openFile}
      />
      {state.kind === "loading" && <div className="notice">Loading {state.what}...</div>}
      {state.kind === "error" && (
        <div className="notice error" role="alert">
          <strong>Could not open {state.what}</strong>
          <div>{state.message}</div>
        </div>
      )}
      {ready ? (
        <Viewer key={ready.id} replay={ready.replay} />
      ) : (
        state.kind !== "loading" && <Empty library={library} onPick={(e) => openUrl(entryUrl(e))} />
      )}
      {dragging && <div className="drop">Drop an .ibcr replay to open it</div>}
    </div>
  );
}

function Empty({ library, onPick }: { library: LibraryEntry[]; onPick(e: LibraryEntry): void }) {
  return (
    <div className="empty">
      <p>
        Drop an <code>.ibcr</code> replay onto this page, or use <em>Open replay</em>. <code>ibc view out/run/replay.ibcr</code>{" "}
        opens one directly, and <code>ibc view --replays out</code> lists a folder of them here.
      </p>
      {library.length > 0 && (
        <ul className="library-list">
          {library.map((e) => (
            <li key={e.path}>
              <button className="link" onClick={() => onPick(e)}>
                {entryLabel(e)}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
