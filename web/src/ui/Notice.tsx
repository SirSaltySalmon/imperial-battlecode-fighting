import { CircleCheck, Info, TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { errorText } from "@/lib/format";
import { Button } from "./Button";

type NoticeTone = "info" | "ok" | "warn" | "bad";

const tones: Record<NoticeTone, { box: string; icon: string; Icon: typeof Info }> = {
  info: { box: "border-line bg-surface", icon: "text-accent-text", Icon: Info },
  ok: { box: "border-transparent bg-ok-soft", icon: "text-ok", Icon: CircleCheck },
  warn: { box: "border-transparent bg-warn-soft", icon: "text-warn", Icon: TriangleAlert },
  bad: { box: "border-transparent bg-bad-soft", icon: "text-bad", Icon: TriangleAlert },
};

/**
 * Something the reader should know before going on, said next to what it is about. `bad` and `warn` are
 * announced (`role="alert"`). The text says what happened and what to do; `action` is the thing to do.
 */
export function Notice({
  tone = "info",
  title,
  action,
  className,
  children,
}: {
  tone?: NoticeTone;
  title?: ReactNode;
  action?: ReactNode;
  className?: string;
  children?: ReactNode;
}) {
  const t = tones[tone];
  return (
    <div role={tone === "bad" || tone === "warn" ? "alert" : "status"} className={cn("flex items-start gap-2.5 rounded-md border px-3 py-2.5", t.box, className)}>
      <t.Icon aria-hidden size={16} strokeWidth={1.75} className={cn("mt-0.5 shrink-0", t.icon)} />
      <div className="min-w-0 flex-1 text-base text-ink">
        {title && <p className="font-medium">{title}</p>}
        {children && <div className={cn("text-ink-2", title && "mt-0.5")}>{children}</div>}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

/** A request failed: the server's own message, and a way to try again when there is one. */
export function ErrorNotice({ error, retry, title = "This did not load", className }: { error: unknown; retry?: () => void; title?: string; className?: string }) {
  return (
    <Notice
      tone="bad"
      title={title}
      className={className}
      action={
        retry && (
          <Button size="sm" onClick={retry}>
            Try again
          </Button>
        )
      }
    >
      {errorText(error)}
    </Notice>
  );
}
