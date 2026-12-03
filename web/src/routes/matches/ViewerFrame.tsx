// The replay viewer framed in a page: 16:9, as wide as its container, nothing drawn over it. The viewer is
// served by the coordinator under /viewer/ (same origin, so it can fetch the replay). Kept small on purpose:
// the live watch page of the organisers frames the viewer the same way.

import type { ReactNode } from "react";
import { viewerUrl } from "@/lib/format";

export function ViewerFrame({ replayUrl, title, live = false }: { replayUrl: string; title: string; live?: boolean }) {
  return (
    <iframe
      src={viewerUrl(replayUrl, { live })}
      title={title}
      allow="fullscreen"
      className="block aspect-video w-full rounded-md border border-line bg-sunken"
    />
  );
}

/** The frame's place while there is nothing to play yet: hatched, at the frame's size. */
export function FramePlaceholder({ children }: { children: ReactNode }) {
  return (
    <div className="hatch flex aspect-video w-full items-center justify-center rounded-md border border-line bg-surface p-6">
      <div className="flex max-w-md flex-col items-center gap-2 rounded-sm bg-surface px-4 py-3 text-center">{children}</div>
    </div>
  );
}
