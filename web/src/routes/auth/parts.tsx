// Pieces the three account pages share: focus on the first field in error, and "you are already signed in".

import { useEffect, type RefObject } from "react";
import { Link } from "react-router";
import { useSession } from "@/lib/app-context";
import { displayName } from "@/lib/session";
import { Button } from "@/ui";

/**
 * After a refused submit, put focus on the first control marked invalid (in document order), so a keyboard or
 * screen reader user lands on what to fix (the error itself is announced by its `role="alert"`). `attempt` changes on every submit, so a second identical error
 * moves focus again.
 */
export function useFocusFirstError(form: RefObject<HTMLFormElement | null>, attempt: number): void {
  useEffect(() => {
    if (attempt === 0) return;
    // With no field to blame (the server refused the whole form), the first field, so focus is not lost on
    // the button that was disabled while the request ran.
    const bad = form.current?.querySelector<HTMLElement>('[aria-invalid="true"]') ?? form.current?.querySelector<HTMLElement>("input");
    bad?.focus();
  }, [attempt, form]);
}

/** Shown in place of a sign-in or sign-up form to someone who is signed in already. */
export function AlreadySignedIn({ next, nextLabel }: { next: string; nextLabel: string }) {
  const { session, signOut } = useSession();
  const who = displayName(session);
  const detail = session.user ? session.user.email : session.via === "token" ? "with a token, in this tab" : null;
  return (
    <div className="flex flex-col gap-4">
      <p className="text-base text-ink-2">
        You are signed in as <span className="font-medium text-ink">{who}</span>
        {detail && <span className="text-ink-3"> ({detail})</span>}.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <Button asChild variant="primary">
          <Link to={next}>{nextLabel}</Link>
        </Button>
        <Button variant="ghost" onClick={() => void signOut()}>
          Sign out
        </Button>
      </div>
    </div>
  );
}

/** Where `next` leads, in words for a button. */
export function continueLabel(next: string): string {
  if (next === "/") return "Go to the overview";
  if (next === "/team" || next.startsWith("/team?")) return "Go to your team";
  return "Continue";
}
