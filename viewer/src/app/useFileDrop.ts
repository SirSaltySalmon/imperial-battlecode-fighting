// Dropping a file anywhere on the page. Returns whether a drag is over the page, for the overlay. Off when
// `enabled` is false (live mode, where the framing page chooses the replay).

import { useEffect, useState } from "react";

export function useFileDrop(onFile: (file: File) => void, enabled = true): boolean {
  const [dragging, setDragging] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    // dragenter and dragleave fire for every element crossed; the drag is over the page while the count is
    // above zero.
    let depth = 0;
    const enter = (e: DragEvent) => {
      e.preventDefault();
      depth++;
      setDragging(true);
    };
    const over = (e: DragEvent) => e.preventDefault();
    const leave = () => {
      depth = Math.max(0, depth - 1);
      if (depth === 0) setDragging(false);
    };
    const end = () => {
      depth = 0;
      setDragging(false);
    };
    const drop = (e: DragEvent) => {
      e.preventDefault();
      end();
      const file = e.dataTransfer?.files[0];
      if (file) onFile(file);
    };
    const events: [string, (e: DragEvent) => void][] = [
      ["dragenter", enter],
      ["dragover", over],
      ["dragleave", leave],
      ["dragend", end],
      ["drop", drop],
    ];
    for (const [name, fn] of events) window.addEventListener(name, fn as EventListener);
    return () => {
      for (const [name, fn] of events) window.removeEventListener(name, fn as EventListener);
    };
  }, [onFile, enabled]);
  return dragging;
}
