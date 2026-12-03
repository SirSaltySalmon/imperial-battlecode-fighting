// The replay viewer framed at 16:9, as large as the window allows, with nothing drawn over it. It passes on
// the viewer's messages about the replay it framed and ignores every other message.

import { useEffect, useRef } from "react";
import { cn } from "@/lib/cn";
import { viewerUrl } from "@/lib/format";
import { acceptViewerMessage, type ViewerMessage } from "./watch-state";

export interface ViewerFrameProps {
  /** The replay's URL as the API gives it (`/v1/matches/…/replay`). */
  replay: string;
  /** Live mode: no result shown before playback reaches it. */
  live?: boolean;
  /** The frame's accessible name: "Game 2 of 3, ram v gyro". */
  title: string;
  onMessage?: (m: ViewerMessage) => void;
  className?: string;
}

/** Remount it (`key`) to load the replay again after an error. */
export function ViewerFrame({ replay, live = false, title, onMessage, className }: ViewerFrameProps) {
  const frame = useRef<HTMLIFrameElement>(null);
  const handler = useRef(onMessage);
  handler.current = onMessage;

  useEffect(() => {
    const listen = (e: MessageEvent) => {
      const m = acceptViewerMessage(e, { origin: window.location.origin, source: frame.current?.contentWindow ?? null, replay });
      if (m) handler.current?.(m);
    };
    window.addEventListener("message", listen);
    return () => window.removeEventListener("message", listen);
  }, [replay]);

  return (
    <div
      // Width follows the height left under the page's own strip, so the whole 16:9 frame stays in view.
      className={cn("mx-auto aspect-video w-full max-w-[calc((100dvh-14rem)*16/9)] overflow-hidden rounded-md border border-line bg-sunken", className)}
    >
      <iframe ref={frame} src={viewerUrl(replay, { live })} title={title} className="size-full border-0" allow="fullscreen" />
    </div>
  );
}
