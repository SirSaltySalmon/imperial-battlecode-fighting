// The bar over the page: what is open, the replay folder menu, and the file picker. A page that frames the
// viewer chooses the replay, so there (`fixed`) the menu, the picker and the replay's address are not shown.

import { useRef } from "react";
import { entryLabel, type LibraryEntry } from "../data/library";

interface Props {
  title: string;
  /** Where the open replay came from, if one is open. */
  source: string | null;
  library: LibraryEntry[];
  /** Index in `library` of the open replay, -1 if none. */
  current: number;
  onPick(entry: LibraryEntry): void;
  onFile(file: File): void;
  live: boolean;
  /** The replay was chosen by the page that frames the viewer. */
  fixed: boolean;
}

export function TopBar({ title, source, library, current, onPick, onFile, live, fixed }: Props) {
  const file = useRef<HTMLInputElement>(null);
  return (
    <header className="top">
      <span className="brand">Duel replay</span>
      <span className="title">{title}</span>
      {source && !fixed && <span className="muted source">{source}</span>}
      {live && <span className="live-tag">Live</span>}
      <span className="spacer" />
      {!fixed && library.length > 0 && (
        <select
          className="library"
          value={current}
          onChange={(e) => {
            const entry = library[Number(e.target.value)];
            if (entry) onPick(entry);
          }}
          title="Replays in the folder given to ibc view --replays"
        >
          <option value={-1}>{library.length} replays in the folder...</option>
          {library.map((e, i) => (
            <option key={e.path} value={i}>
              {entryLabel(e)}
            </option>
          ))}
        </select>
      )}
      {!fixed && (
        <>
          <button onClick={() => file.current?.click()}>Open replay</button>
          <input
            ref={file}
            type="file"
            accept=".ibcr"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) onFile(f);
              e.target.value = "";
            }}
          />
        </>
      )}
    </header>
  );
}
