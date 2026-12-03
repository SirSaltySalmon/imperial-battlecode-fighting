// The replay viewer framed in a page: 16:9 (3:4 on a phone), as wide as its container, nothing drawn over it. The viewer is
// served by the coordinator under /viewer/ (same origin, so it can fetch the replay). It passes on the
// viewer's messages about the replay it framed and ignores every other message. It passes the site's theme on.

import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { viewerUrl } from "@/lib/format";

export type ViewerMessageType = "ready" | "ended" | "error";

export interface ViewerMessage {
  type: ViewerMessageType;
  replay: string;
  message?: string;
}

/** The parts of a `MessageEvent` the check reads. */
export interface MessageLike {
  origin: string;
  source: unknown;
  data: unknown;
}

/**
 * The viewer's message about the replay this page framed, or `null` for anything else: another origin,
 * another window, another sender on the same window, or another replay (a game the page has moved on from).
 */
export function acceptViewerMessage(e: MessageLike, expect: { origin: string; source: unknown; replay: string }): ViewerMessage | null {
  if (e.origin !== expect.origin || e.source === null || e.source !== expect.source) return null;
  const d = e.data;
  if (!d || typeof d !== "object") return null;
  const m = d as Record<string, unknown>;
  if (m.source !== "ibc-viewer" || m.replay !== expect.replay) return null;
  if (m.type !== "ready" && m.type !== "ended" && m.type !== "error") return null;
  return { type: m.type, replay: m.replay, message: typeof m.message === "string" ? m.message : undefined };
}

export interface ViewerFrameProps {
  /** The replay's URL as the API gives it (`/v1/matches/…/replay`). */
  replay: string;
  /** Live mode: no result shown before playback reaches it. */
  live?: boolean;
  /** The frame's accessible name: "Game 2 of 3, ram v gyro". */
  title: string;
  /** The viewer has loaded the replay. */
  onReady?: () => void;
  /** Playback reached the end. */
  onEnded?: () => void;
  /** The viewer could not load or play the replay. */
  onError?: (message: string | undefined) => void;
  className?: string;
}

/** Remount it (`key`) to load the replay again after an error. */
export function ViewerFrame({ replay, live = false, title, onReady, onEnded, onError, className }: ViewerFrameProps) {
  const frame = useRef<HTMLIFrameElement>(null);
  // The site's theme when the frame opened. Read once: changing the frame's address would reload the game.
  const [theme] = useState<"dark" | "light">(() => (document.documentElement.dataset.theme === "light" ? "light" : "dark"));
  const handlers = useRef({ onReady, onEnded, onError });
  handlers.current = { onReady, onEnded, onError };

  useEffect(() => {
    const listen = (e: MessageEvent) => {
      const m = acceptViewerMessage(e, { origin: window.location.origin, source: frame.current?.contentWindow ?? null, replay });
      if (m?.type === "ready") handlers.current.onReady?.();
      else if (m?.type === "ended") handlers.current.onEnded?.();
      else if (m?.type === "error") handlers.current.onError?.(m.message);
    };
    window.addEventListener("message", listen);
    return () => window.removeEventListener("message", listen);
  }, [replay]);

  return (
    // 16:9 from the small breakpoint up; on a phone a 16:9 frame is too short to show the arena under the bars.
    <div className={cn("aspect-[3/4] w-full overflow-hidden rounded-md border border-line bg-sunken sm:aspect-video", className)}>
      <iframe ref={frame} src={viewerUrl(replay, { live, theme })} title={title} className="block size-full border-0" allow="fullscreen" />
    </div>
  );
}
