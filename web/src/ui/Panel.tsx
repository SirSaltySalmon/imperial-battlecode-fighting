import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

export interface PanelProps {
  /** A section heading (an `h2`). */
  title?: ReactNode;
  /** One line under the title. */
  description?: ReactNode;
  /** Buttons or links at the right of the header. */
  actions?: ReactNode;
  /** No padding around the body: for a table or a list that runs edge to edge. */
  flush?: boolean;
  className?: string;
  children: ReactNode;
}

/**
 * A bordered region of a page: one subject, one heading. Panels do not nest; inside a panel, group with
 * spacing and a hairline (`border-t border-line`), not with another box.
 */
export function Panel({ title, description, actions, flush = false, className, children }: PanelProps) {
  const header = title !== undefined || actions !== undefined;
  return (
    <section className={cn("min-w-0 rounded-md border border-line bg-surface", className)}>
      {header && (
        <header className="flex min-h-11 flex-wrap items-center gap-x-4 gap-y-1 border-b border-line px-4 py-2">
          <div className="min-w-0 flex-1">
            {title !== undefined && <h2 className="truncate text-base font-semibold text-ink">{title}</h2>}
            {description && <p className="text-sm text-ink-3">{description}</p>}
          </div>
          {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
        </header>
      )}
      <div className={cn(!flush && "p-4")}>{children}</div>
    </section>
  );
}

/** Label and value pairs: the facts of one thing. Two columns from `sm` up. */
export function Facts({ className, children }: { className?: string; children: ReactNode }) {
  return <dl className={cn("grid grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-[max-content_1fr]", className)}>{children}</dl>;
}

export function Fact({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <>
      <dt className="text-sm text-ink-3 sm:py-0.5">{label}</dt>
      <dd className="min-w-0 text-base text-ink sm:py-0.5">{children}</dd>
    </>
  );
}

/**
 * A number with its name, for a row of them at the top of a dashboard or a profile. The label is above and
 * small; the value is the interface's own weight, not a poster.
 */
export function Stat({ label, value, hint, className }: { label: ReactNode; value: ReactNode; hint?: ReactNode; className?: string }) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-0.5", className)}>
      <span className="text-sm text-ink-3">{label}</span>
      <span className="nums truncate text-xl font-semibold text-ink">{value}</span>
      {hint && <span className="text-sm text-ink-3">{hint}</span>}
    </div>
  );
}
