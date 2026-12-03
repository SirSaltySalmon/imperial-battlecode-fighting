import { useState } from "react";

/**
 * `value`, except that while `hold` is true it keeps the one it had when the hold began. The latest value is
 * taken as soon as the hold ends. (React's "adjust state during render" pattern: no effect, no extra paint.)
 */
export function useHeldWhile<T>(value: T, hold: boolean): T {
  const [held, setHeld] = useState(value);
  // A hold that began before the first value arrived holds that first value.
  if ((!hold || held === undefined) && held !== value) setHeld(value);
  return hold ? (held ?? value) : value;
}
