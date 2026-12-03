import { Check, Copy } from "lucide-react";
import { AnimatePresence } from "motion/react";
import * as m from "motion/react-m";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { Tooltip } from "./Tooltip";

/** Copies `value`, and says so for two seconds by swapping its icon. */
export function CopyButton({ value, label = "Copy", className }: { value: string; label?: string; className?: string }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      return; // No clipboard access: the value is still on screen to select.
    }
    setCopied(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), 2000);
  };
  return (
    <Tooltip label={copied ? "Copied" : label}>
      <button
        type="button"
        onClick={copy}
        aria-label={copied ? "Copied" : label}
        className={cn("hit inline-flex size-7 shrink-0 items-center justify-center rounded-sm text-ink-3 hover:bg-wash hover:text-ink", className)}
      >
        <AnimatePresence mode="popLayout" initial={false}>
          <m.span
            key={copied ? "done" : "copy"}
            initial={{ opacity: 0, scale: 0.6 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.6 }}
            transition={{ duration: 0.12 }}
            className={cn("inline-flex", copied && "text-ok")}
          >
            {copied ? <Check aria-hidden size={16} strokeWidth={1.75} /> : <Copy aria-hidden size={16} strokeWidth={1.5} />}
          </m.span>
        </AnimatePresence>
      </button>
    </Tooltip>
  );
}

/** A value to copy, shown whole: a join code, a token, a command. */
export function CopyField({ value, label, className }: { value: string; label: string; className?: string }) {
  return (
    <div className={cn("flex h-8 items-center rounded-sm border border-line bg-sunken pr-0.5 pl-2.5", className)}>
      <code className="min-w-0 flex-1 truncate text-ink" translate="no">
        {value}
      </code>
      <CopyButton value={value} label={label} />
    </div>
  );
}

/** Commands or code to read and copy. `children` is what is shown; `copy` is what is copied when they differ. */
export function CodeBlock({ children, copy, className }: { children: string; copy?: string; className?: string }) {
  return (
    <div className={cn("relative rounded-md border border-line bg-sunken", className)}>
      <pre className="overflow-x-auto p-3 pr-11 leading-5 text-ink" translate="no">
        <code>{children}</code>
      </pre>
      <CopyButton value={copy ?? children} className="absolute top-1.5 right-1.5 bg-sunken" />
    </div>
  );
}

/** An id, a hash, a seed inline: monospace, never translated. `title` carries the full value when shortened. */
export function Mono({ title, className, children }: { title?: string; className?: string; children: ReactNode }) {
  return (
    <code translate="no" title={title} className={cn("text-ink-2", className)}>
      {children}
    </code>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="inline-flex h-5 min-w-5 items-center justify-center rounded-sm border border-line bg-surface px-1 text-xs font-medium text-ink-2">{children}</kbd>;
}
