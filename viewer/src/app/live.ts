// The page's options from its URL, and the messages a live viewer sends to the page that frames it. No React
// here, so the shapes are tested without a browser.

export type Theme = "light" | "dark";

export interface Options {
  /** `?replay=<url>`, as given. */
  replay: string | null;
  /** `?live=1`: a streamed final; nothing that tells how the match ends is shown before playback gets there. */
  live: boolean;
  /** `?theme=dark|light`; null follows the system setting. */
  theme: Theme | null;
}

export function readOptions(search: string): Options {
  const params = new URLSearchParams(search);
  const theme = params.get("theme");
  const live = params.get("live");
  return {
    replay: params.get("replay"),
    live: live === "1" || live === "true",
    theme: theme === "dark" || theme === "light" ? theme : null,
  };
}

export type LiveEvent = "ready" | "ended" | "error";

export interface LiveMessage {
  source: "ibc-viewer";
  type: LiveEvent;
  /** The `?replay=` parameter, as given, so a page framing several viewers knows which one spoke. */
  replay: string | null;
  message?: string;
}

export function liveMessage(type: LiveEvent, replay: string | null, message?: string): LiveMessage {
  return message === undefined ? { source: "ibc-viewer", type, replay } : { source: "ibc-viewer", type, replay, message };
}

/** Tell the framing page (same origin only) what happened. Does nothing outside a frame, or where the page
 * has no origin to name (a sandboxed frame, a file), and never throws: a message is never worth the viewer. */
export function postToParent(msg: LiveMessage, win: Window = window): void {
  const origin = win.location.origin;
  if (win.parent === win || !origin || origin === "null") return;
  try {
    win.parent.postMessage(msg, origin);
  } catch {
    // Nothing listens that we could tell.
  }
}
