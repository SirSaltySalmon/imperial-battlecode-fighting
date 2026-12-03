import { Toaster as Sonner, toast } from "sonner";

/**
 * `toast.success("Version uploaded")`, `toast.error(errorText(e))`: the result of an action whose effect is
 * not otherwise visible where the person is looking. If the page itself shows the result (a new row, a changed
 * tag), no toast. Never the only place an error is shown for a form: that goes next to the field.
 */
export { toast };

/** Mounted once by the app. */
export function Toaster({ theme }: { theme: "light" | "dark" }) {
  return (
    <Sonner
      theme={theme}
      position="bottom-right"
      gap={8}
      toastOptions={{
        unstyled: true,
        classNames: {
          toast: "flex w-(--width) items-start gap-2.5 rounded-lg bg-raised px-3.5 py-3 text-base text-ink shadow-overlay",
          title: "font-medium",
          description: "text-ink-2",
          icon: "mt-0.5 shrink-0",
          success: "[&_[data-icon]]:text-ok",
          error: "[&_[data-icon]]:text-bad",
          warning: "[&_[data-icon]]:text-warn",
          actionButton: "ml-auto shrink-0 rounded-sm border border-line px-2 text-sm font-medium hover:bg-wash",
        },
      }}
    />
  );
}
