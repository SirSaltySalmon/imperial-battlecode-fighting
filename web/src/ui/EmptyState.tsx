import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

/**
 * Nothing here yet. Says why in one line, and offers the one action that would put something here. Not for
 * errors (`ErrorNotice`) and not for loading (`Skeleton`).
 */
export function EmptyState({ icon, title, children, action, className }: { icon?: ReactNode; title: string; children?: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={cn("flex flex-col items-center gap-1 px-6 py-10 text-center", className)}>
      {icon && <div className="mb-2 text-ink-4">{icon}</div>}
      <p className="text-base font-medium text-ink">{title}</p>
      {children && <p className="max-w-prose text-base text-ink-3">{children}</p>}
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}

/** The shape of content that is on its way. Give it the size of what will replace it, so nothing jumps. */
export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cn("h-4 animate-skeleton rounded-sm bg-wash motion-reduce:animate-none", className)} />;
}

/** Rows of a table or list that is loading. */
export function SkeletonRows({ rows = 6, className }: { rows?: number; className?: string }) {
  return (
    <div role="status" aria-label="Loading" className={cn("flex flex-col", className)}>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex h-9 items-center gap-4 border-b border-line px-4 last:border-b-0">
          <Skeleton className="w-8" />
          <Skeleton className="w-40" />
          <Skeleton className="ml-auto w-16" />
        </div>
      ))}
    </div>
  );
}
