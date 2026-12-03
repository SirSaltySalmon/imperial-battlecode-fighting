// A file input that is also a drop target. The real `<input type="file">` stays in the page (visually
// hidden), so Tab reaches it, Space opens the picker and a screen reader names it from the field's label.

import { FileUp } from "lucide-react";
import { useState, type DragEvent, type Ref } from "react";
import { cn } from "@/lib/cn";
import { formatBytes } from "@/lib/format";
import type { ControlProps } from "@/ui";

export function DropFile({
  control,
  file,
  onFile,
  inputRef,
}: {
  control: ControlProps;
  file: File | null;
  onFile: (file: File | null) => void;
  inputRef: Ref<HTMLInputElement>;
}) {
  const [over, setOver] = useState(false);
  const drop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    const f = e.dataTransfer.files[0];
    if (f) onFile(f);
  };
  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={drop}
    >
      <input
        {...control}
        ref={inputRef}
        type="file"
        accept=".wasm,application/wasm"
        className="peer sr-only"
        onChange={(e) => onFile(e.currentTarget.files?.[0] ?? null)}
      />
      <label
        htmlFor={control.id}
        className={cn(
          "flex min-h-16 cursor-pointer items-center gap-3 rounded-sm border border-dashed px-3 py-2.5",
          "transition-colors duration-120 ease-out peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent-text",
          over ? "border-accent-text bg-accent-soft" : "border-line-strong bg-sunken hover:border-ink-3",
          control["aria-invalid"] && "border-bad",
        )}
      >
        <FileUp aria-hidden size={16} strokeWidth={1.5} className="shrink-0 text-ink-3" />
        {file ? (
          <span className="flex min-w-0 flex-1 flex-col">
            <code className="truncate text-ink" title={file.name} translate="no">
              {file.name}
            </code>
            <span className="nums text-sm text-ink-3">{formatBytes(file.size)} · choose or drop another to replace it</span>
          </span>
        ) : (
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="font-medium text-ink">Choose a .wasm file</span>
            <span className="text-sm text-ink-3">or drop it here</span>
          </span>
        )}
      </label>
    </div>
  );
}
