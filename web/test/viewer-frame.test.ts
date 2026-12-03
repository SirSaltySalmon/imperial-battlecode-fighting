import { describe, expect, it } from "vitest";
import { acceptViewerMessage } from "@/ui/ViewerFrame";

describe("ViewerFrame's message check", () => {
  it("accepts only the framed viewer's messages about the framed replay", () => {
    const win = {};
    const expect_ = { origin: "http://x", source: win, replay: "/v1/matches/m/replay" };
    const ok = { origin: "http://x", source: win, data: { source: "ibc-viewer", type: "ended", replay: "/v1/matches/m/replay" } };
    expect(acceptViewerMessage(ok, expect_)).toEqual({ type: "ended", replay: "/v1/matches/m/replay", message: undefined });
    expect(acceptViewerMessage({ ...ok, origin: "http://evil" }, expect_)).toBeNull();
    expect(acceptViewerMessage({ ...ok, source: {} }, expect_)).toBeNull();
    expect(acceptViewerMessage({ ...ok, source: null }, { ...expect_, source: null })).toBeNull();
    expect(acceptViewerMessage({ ...ok, data: { ...ok.data, source: "other" } }, expect_)).toBeNull();
    expect(acceptViewerMessage({ ...ok, data: { ...ok.data, replay: "/v1/matches/old/replay" } }, expect_)).toBeNull();
    expect(acceptViewerMessage({ ...ok, data: { ...ok.data, type: "result" } }, expect_)).toBeNull();
    expect(acceptViewerMessage({ ...ok, data: "ended" }, expect_)).toBeNull();
    expect(acceptViewerMessage({ ...ok, data: { ...ok.data, type: "error", message: "bad" } }, expect_)?.message).toBe("bad");
  });
});
