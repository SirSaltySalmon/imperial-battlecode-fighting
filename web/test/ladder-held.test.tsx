// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useHeldWhile } from "../src/routes/ladder/held";

describe("useHeldWhile", () => {
  it("keeps the value from before the hold, and takes the latest when it ends", () => {
    const { result, rerender } = renderHook(({ v, hold }) => useHeldWhile(v, hold), { initialProps: { v: "a", hold: false } });
    expect(result.current).toBe("a");
    rerender({ v: "a", hold: true });
    rerender({ v: "b", hold: true });
    expect(result.current).toBe("a");
    rerender({ v: "b", hold: false });
    expect(result.current).toBe("b");
  });
  it("shows the first value even if it arrives during a hold", () => {
    const { result, rerender } = renderHook(({ v, hold }) => useHeldWhile<string | undefined>(v, hold), {
      initialProps: { v: undefined as string | undefined, hold: true },
    });
    rerender({ v: "a", hold: true });
    expect(result.current).toBe("a");
  });
});
