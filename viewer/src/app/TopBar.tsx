// The bar over the page: what is open, the replay folder menu, and the file picker.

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
}

export function TopBar({ title, source, library, current, onPick, onFile }: Props) {
  const file = useRef<HTMLInputElement>(null);
  return (
    <header className="top">
      <span className="brand">Duel replay</span>
      <span className="title">{title}</span>
      {source && <span className="muted">{source}</span>}
      <span className="spacer" />
      {library.length > 0 && (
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
    </header>
  );
}
