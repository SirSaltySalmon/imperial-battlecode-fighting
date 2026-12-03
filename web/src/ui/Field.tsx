import { Switch as RadixSwitch } from "radix-ui";
import { ChevronDown } from "lucide-react";
import { useId, type InputHTMLAttributes, type ReactNode, type Ref, type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";
import { cn } from "@/lib/cn";

const control =
  "w-full rounded-sm border border-line-strong bg-sunken text-base text-ink placeholder:text-ink-3 " +
  "transition-[border-color,box-shadow] duration-120 ease-out hover:border-ink-3 " +
  "disabled:opacity-50 aria-invalid:border-bad";

/** What `Field` hands the control it wraps, so the label, hint and error belong to it. */
export interface ControlProps {
  id: string;
  "aria-describedby"?: string;
  "aria-invalid"?: true;
}

export interface FieldProps {
  label: string;
  /** Standing help under the control: a format, a limit, what the value is used for. */
  hint?: ReactNode;
  /** What is wrong with the value and how to fix it. Shown in place of the hint. */
  error?: ReactNode;
  /** Marks the label "optional". Required is the default and is not marked. */
  optional?: boolean;
  className?: string;
  children: (control: ControlProps) => ReactNode;
}

/**
 * A labelled control. The label is always visible; a placeholder is an example, never the label.
 *
 *   <Field label="Team name" hint="Up to 40 characters." error={error}>
 *     {(c) => <Input {...c} name="name" maxLength={40} />}
 *   </Field>
 */
export function Field({ label, hint, error, optional, className, children }: FieldProps) {
  const id = useId();
  const note = error ?? hint;
  const noteId = note ? `${id}-note` : undefined;
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <label htmlFor={id} className="text-sm font-medium text-ink">
        {label}
        {optional && <span className="ml-1.5 font-normal text-ink-3">optional</span>}
      </label>
      {children({ id, "aria-describedby": noteId, "aria-invalid": error ? true : undefined })}
      {note && (
        <p id={noteId} role={error ? "alert" : undefined} className={cn("text-sm", error ? "text-bad" : "text-ink-3")}>
          {note}
        </p>
      )}
    </div>
  );
}

export function Input({ className, ref, ...rest }: InputHTMLAttributes<HTMLInputElement> & { ref?: Ref<HTMLInputElement> }) {
  return <input ref={ref} className={cn(control, "h-8 px-2.5", className)} {...rest} />;
}

export function Textarea({ className, ref, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement> & { ref?: Ref<HTMLTextAreaElement> }) {
  return <textarea ref={ref} className={cn(control, "min-h-20 px-2.5 py-1.5", className)} {...rest} />;
}

/** The native select: the platform's own list, keyboard and mobile picker. */
export function Select({ className, children, ref, ...rest }: SelectHTMLAttributes<HTMLSelectElement> & { ref?: Ref<HTMLSelectElement> }) {
  return (
    <span className={cn("relative inline-flex w-full", className)}>
      <select ref={ref} className={cn(control, "h-8 appearance-none py-0 pr-8 pl-2.5")} {...rest}>
        {children}
      </select>
      <ChevronDown aria-hidden size={16} strokeWidth={1.5} className="pointer-events-none absolute top-2 right-2 text-ink-3" />
    </span>
  );
}

/** A checkbox with its label: one target. */
export function Checkbox({ label, hint, className, ...rest }: InputHTMLAttributes<HTMLInputElement> & { label: ReactNode; hint?: ReactNode }) {
  const id = useId();
  return (
    <div className={cn("flex items-start gap-2", className)}>
      <input id={id} type="checkbox" className="mt-0.5 size-4 shrink-0 accent-accent" aria-describedby={hint ? `${id}-hint` : undefined} {...rest} />
      <div className="flex flex-col">
        <label htmlFor={id} className="text-base text-ink">
          {label}
        </label>
        {hint && (
          <span id={`${id}-hint`} className="text-sm text-ink-3">
            {hint}
          </span>
        )}
      </div>
    </div>
  );
}

/** A setting that takes effect at once. For a choice that is submitted with a form, use `Checkbox`. */
export function Switch({
  label,
  hint,
  checked,
  onCheckedChange,
  disabled,
  className,
}: {
  label: ReactNode;
  hint?: ReactNode;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
  className?: string;
}) {
  const id = useId();
  return (
    <div className={cn("flex items-start gap-2.5", className)}>
      <RadixSwitch.Root
        id={id}
        checked={checked}
        onCheckedChange={onCheckedChange}
        disabled={disabled}
        aria-describedby={hint ? `${id}-hint` : undefined}
        className="mt-0.5 inline-flex h-4.5 w-8 shrink-0 items-center rounded-full border border-line-strong bg-sunken transition-colors duration-120 ease-out disabled:opacity-50 data-[state=checked]:border-accent data-[state=checked]:bg-accent"
      >
        <RadixSwitch.Thumb className="block size-3 translate-x-0.5 rounded-full bg-ink-3 transition-transform duration-120 ease-out data-[state=checked]:translate-x-4 data-[state=checked]:bg-accent-ink" />
      </RadixSwitch.Root>
      <div className="flex flex-col">
        <label htmlFor={id} className="text-base text-ink">
          {label}
        </label>
        {hint && (
          <span id={`${id}-hint`} className="text-sm text-ink-3">
            {hint}
          </span>
        )}
      </div>
    </div>
  );
}
