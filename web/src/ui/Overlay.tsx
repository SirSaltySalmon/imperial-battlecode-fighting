import { AlertDialog, Dialog as RadixDialog, DropdownMenu } from "radix-ui";
import { X } from "lucide-react";
import { useState, type ComponentProps, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { errorText } from "@/lib/format";
import { Button, type ButtonVariant } from "./Button";

const scrim = "fixed inset-0 z-40 bg-scrim data-[state=open]:animate-fade-in data-[state=closed]:animate-fade-out";
const sheet =
  "fixed top-[12dvh] left-1/2 z-40 flex max-h-[76dvh] w-[calc(100vw-2rem)] -translate-x-1/2 flex-col rounded-lg bg-raised shadow-overlay " +
  "data-[state=open]:animate-overlay-in data-[state=closed]:animate-overlay-out";

export interface DialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: ReactNode;
  /** Buttons, right-aligned: the cancel first, the action last. */
  footer?: ReactNode;
  width?: "sm" | "md";
  children?: ReactNode;
}

/**
 * A task that needs the page out of the way: a short form, a detail that must be read before going on. If it
 * can sit in the page, it should. Escape, the close button and a click outside all close it.
 */
export function Dialog({ open, onOpenChange, title, description, footer, width = "sm", children }: DialogProps) {
  return (
    <RadixDialog.Root open={open} onOpenChange={onOpenChange}>
      <RadixDialog.Portal>
        <RadixDialog.Overlay className={scrim} />
        <RadixDialog.Content className={cn(sheet, width === "sm" ? "max-w-md" : "max-w-xl")} aria-describedby={description ? undefined : ""}>
          <header className="flex items-start gap-4 px-5 pt-4 pb-3">
            <div className="min-w-0 flex-1">
              <RadixDialog.Title className="text-lg font-semibold text-ink">{title}</RadixDialog.Title>
              {description && <RadixDialog.Description className="mt-1 text-base text-ink-2">{description}</RadixDialog.Description>}
            </div>
            <RadixDialog.Close aria-label="Close" className="hit -mr-1.5 inline-flex size-7 items-center justify-center rounded-sm text-ink-3 hover:bg-wash hover:text-ink">
              <X aria-hidden size={16} strokeWidth={1.5} />
            </RadixDialog.Close>
          </header>
          {children && <div className="min-h-0 overflow-y-auto overscroll-contain px-5 pb-4">{children}</div>}
          {footer && <footer className="flex justify-end gap-2 border-t border-line px-5 py-3">{footer}</footer>}
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}

export interface ConfirmProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  /** What will happen, and whether it can be undone. */
  description: ReactNode;
  /** The verb of the action: "Leave team", "Reveal result". */
  confirmLabel: string;
  variant?: Extract<ButtonVariant, "primary" | "danger">;
  /** Runs the action. The dialog stays open, with the button busy, until it settles; a rejection is shown. */
  onConfirm: () => Promise<unknown> | void;
}

/** Asks before something that cannot be taken back. Only Cancel and the action close it. */
export function Confirm({ open, onOpenChange, title, description, confirmLabel, variant = "danger", onConfirm }: ConfirmProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      await onConfirm();
      onOpenChange(false);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <AlertDialog.Root
      open={open}
      onOpenChange={(next) => {
        if (!busy) {
          setError(null);
          onOpenChange(next);
        }
      }}
    >
      <AlertDialog.Portal>
        <AlertDialog.Overlay className={scrim} />
        <AlertDialog.Content className={cn(sheet, "max-w-md")}>
          <div className="px-5 pt-4 pb-4">
            <AlertDialog.Title className="text-lg font-semibold text-ink">{title}</AlertDialog.Title>
            <AlertDialog.Description className="mt-1 text-base text-ink-2">{description}</AlertDialog.Description>
            {error && (
              <p role="alert" className="mt-3 text-base text-bad">
                {error}
              </p>
            )}
          </div>
          <footer className="flex justify-end gap-2 border-t border-line px-5 py-3">
            <AlertDialog.Cancel asChild>
              <Button disabled={busy}>Cancel</Button>
            </AlertDialog.Cancel>
            <Button variant={variant} loading={busy} onClick={run}>
              {confirmLabel}
            </Button>
          </footer>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}

/** A menu of actions on one thing. `trigger` is the button that opens it. */
export function Menu({ trigger, align = "end", children }: { trigger: ReactNode; align?: "start" | "end"; children: ReactNode }) {
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>{trigger}</DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align={align}
          sideOffset={6}
          collisionPadding={8}
          className="z-40 min-w-48 origin-(--radix-dropdown-menu-content-transform-origin) rounded-lg bg-raised p-1 shadow-overlay data-[state=open]:animate-overlay-in data-[state=closed]:animate-overlay-out"
        >
          {children}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

const item =
  "flex h-8 cursor-pointer items-center gap-2 rounded-sm px-2 text-base text-ink outline-none select-none " +
  "data-highlighted:bg-accent-soft data-disabled:cursor-not-allowed data-disabled:opacity-50";

export function MenuItem({ icon, danger, className, children, ...rest }: ComponentProps<typeof DropdownMenu.Item> & { icon?: ReactNode; danger?: boolean }) {
  return (
    <DropdownMenu.Item className={cn(item, danger && "text-bad", className)} {...rest}>
      {icon && <span className="text-ink-3">{icon}</span>}
      {children}
    </DropdownMenu.Item>
  );
}

export function MenuLabel({ children }: { children: ReactNode }) {
  return <DropdownMenu.Label className="px-2 pt-1.5 pb-1 text-xs font-medium text-ink-3">{children}</DropdownMenu.Label>;
}

export function MenuSeparator() {
  return <DropdownMenu.Separator className="-mx-1 my-1 h-px bg-line" />;
}
