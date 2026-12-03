// The choice of live rounds, in words: the presets, a custom number, and one line on what the choice holds
// in this format.

import { useId, useState } from "react";
import { cn } from "@/lib/cn";
import { Input } from "@/ui";
import { liveRoundPresets, MAX_LIVE_ROUNDS, liveRoundsMeaning } from "./logic";

const radio = "mt-0.5 size-4 shrink-0 accent-accent";

export interface LiveRoundsPickerProps {
  format: "single" | "double";
  /** The last valid choice. */
  value: number;
  /** A whole number from 0 to 64, or `null` while the custom number is not one. */
  onChange: (n: number | null) => void;
  /** Teams in the field, when known, to say when every round would be held. */
  teams?: number;
  disabled?: boolean;
}

export function LiveRoundsPicker({ format, value, onChange, teams, disabled }: LiveRoundsPickerProps) {
  const id = useId();
  const presets = liveRoundPresets(format);
  const isPreset = presets.some((p) => p.value === value);
  const [custom, setCustom] = useState(!isPreset);
  const [text, setText] = useState(isPreset ? "4" : String(value));
  const n = Number(text);
  const customValid = text.trim() !== "" && Number.isInteger(n) && n >= 0 && n <= MAX_LIVE_ROUNDS;

  const pickCustom = (next: string) => {
    setText(next);
    const v = Number(next);
    onChange(next.trim() !== "" && Number.isInteger(v) && v >= 0 && v <= MAX_LIVE_ROUNDS ? v : null);
  };

  return (
    <fieldset className="flex flex-col gap-1.5" disabled={disabled}>
      <legend className="mb-1.5 text-sm font-medium text-ink">Live rounds</legend>
      {presets.map((p) => (
        <label key={p.value} className="flex items-start gap-2 text-base text-ink">
          <input
            type="radio"
            name={`${id}-live`}
            className={radio}
            checked={!custom && value === p.value}
            onChange={() => {
              setCustom(false);
              onChange(p.value);
            }}
          />
          {p.label}
        </label>
      ))}
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex items-start gap-2 text-base text-ink">
          <input
            type="radio"
            name={`${id}-live`}
            className={radio}
            checked={custom}
            onChange={() => {
              setCustom(true);
              pickCustom(text);
            }}
          />
          Hold the last
        </label>
        <Input
          aria-label="Number of live rounds"
          aria-invalid={custom && !customValid ? true : undefined}
          inputMode="numeric"
          className="w-16"
          value={text}
          onFocus={() => {
            if (!custom) {
              setCustom(true);
              pickCustom(text);
            }
          }}
          onChange={(e) => pickCustom(e.target.value)}
        />
        <span className="text-base text-ink">rounds</span>
      </div>
      <p className={cn("mt-1 text-sm", custom && !customValid ? "text-bad" : "text-ink-3")} role={custom && !customValid ? "alert" : undefined}>
        {custom && !customValid ? `Give a whole number from 0 to ${MAX_LIVE_ROUNDS}.` : liveRoundsMeaning(format, custom ? n : value, teams)}
      </p>
    </fieldset>
  );
}
