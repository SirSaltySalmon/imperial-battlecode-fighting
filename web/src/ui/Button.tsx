import { Slot } from "radix-ui";
import type { ButtonHTMLAttributes, ReactNode, Ref } from "react";
import { cn } from "@/lib/cn";
import { Spinner } from "./Spinner";
import { Tooltip } from "./Tooltip";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";
export type ButtonSize = "sm" | "md" | "lg";

const base =
  "inline-flex shrink-0 items-center justify-center gap-1.5 rounded-sm font-medium whitespace-nowrap select-none " +
  "transition-[background-color,border-color,color,transform] duration-120 ease-out " +
  "active:not-disabled:scale-[0.97] motion-reduce:transform-none " +
  "disabled:opacity-50 aria-disabled:opacity-50";

const variants: Record<ButtonVariant, string> = {
  primary: "bg-accent text-accent-ink hover:not-disabled:bg-accent-hover",
  secondary: "border border-line bg-surface text-ink hover:not-disabled:border-line-strong hover:not-disabled:bg-wash",
  ghost: "text-ink-2 hover:not-disabled:bg-wash hover:not-disabled:text-ink",
  danger: "bg-bad-fill text-accent-ink hover:not-disabled:brightness-110",
};

const sizes: Record<ButtonSize, string> = {
  sm: "h-7 px-2 text-sm",
  md: "h-8 px-3 text-base",
  lg: "h-9 px-4 text-base",
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** A 16px icon before the label. */
  icon?: ReactNode;
  /** The request this button started is running: it shows a spinner and cannot be pressed again. */
  loading?: boolean;
  /** Render the child (a `<Link>`, an `<a>`) with the button's look instead of a `<button>`. */
  asChild?: boolean;
  ref?: Ref<HTMLButtonElement>;
}

/**
 * One primary button per view at most. The label says what happens ("Upload version", not "Submit").
 * `loading` keeps the label, so the button does not change width.
 */
export function Button({
  variant = "secondary",
  size = "md",
  icon,
  loading = false,
  asChild = false,
  className,
  children,
  disabled,
  type,
  ...rest
}: ButtonProps) {
  const classes = cn(base, variants[variant], sizes[size], className);
  if (asChild) {
    return (
      <Slot.Root className={classes} {...rest}>
        {children}
      </Slot.Root>
    );
  }
  return (
    <button type={type ?? "button"} className={classes} disabled={disabled || loading} aria-busy={loading || undefined} {...rest}>
      {loading ? <Spinner /> : icon}
      {children}
    </button>
  );
}

export interface IconButtonProps extends Omit<ButtonProps, "children" | "icon" | "asChild"> {
  /** What it does: the accessible name and the tooltip. */
  label: string;
  children: ReactNode;
}

const iconSizes: Record<ButtonSize, string> = { sm: "size-7", md: "size-8", lg: "size-9" };

/** A button that is only an icon. It always has a name and a tooltip. */
export function IconButton({ label, variant = "ghost", size = "md", className, children, loading, disabled, type, ...rest }: IconButtonProps) {
  return (
    <Tooltip label={label}>
      <button
        type={type ?? "button"}
        aria-label={label}
        className={cn(base, variants[variant], iconSizes[size], "hit", className)}
        disabled={disabled || loading}
        aria-busy={loading || undefined}
        {...rest}
      >
        {loading ? <Spinner /> : children}
      </button>
    </Tooltip>
  );
}
