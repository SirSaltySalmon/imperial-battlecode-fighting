// /device?code=…: where `ibc login` sends people to approve a CLI sign-in (the device flow of docs/api/auth.md).

import { useMutation } from "@tanstack/react-query";
import { LogIn } from "lucide-react";
import { useRef, useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router";
import { useApi, useSession } from "@/lib/app-context";
import { displayName } from "@/lib/session";
import { Button, ErrorNotice, Field, Input, Mono, Notice, Page, Skeleton, TextLink } from "@/ui";
import { checkUserCode, deviceRefusal, formatUserCode, normalizeUserCode, withNext, type DeviceRefusal } from "./logic";

const DESCRIPTION = (
  <>
    Approving lets the <Mono>ibc</Mono> CLI that showed you this code act as you, until you run <Mono>ibc logout</Mono> there.
  </>
);

export function Component() {
  const { session, loading, error, refresh } = useSession();
  const [params] = useSearchParams();
  const code = params.get("code") ?? "";

  let body;
  if (loading) body = <Loading />;
  else if (error) body = <ErrorNotice error={error} retry={() => void refresh()} title="Could not check who is signed in" />;
  else if (session.via === "none") body = <SignInFirst code={code} />;
  else if (!session.user) body = <TokenHasNoUser />;
  else body = <Approve initial={code} />;

  return (
    <Page title="Approve a CLI sign-in" width="form" description={DESCRIPTION}>
      {body}
    </Page>
  );
}

function Loading() {
  return (
    <div role="status" aria-label="Loading" className="flex flex-col gap-4">
      <Skeleton className="h-4 w-24" />
      <Skeleton className="h-8 w-full" />
      <Skeleton className="h-8 w-36" />
    </div>
  );
}

function SignInFirst({ code }: { code: string }) {
  const here = code ? `/device?code=${encodeURIComponent(formatUserCode(code))}` : "/device";
  return (
    <div className="flex flex-col gap-4">
      {code && (
        <p className="text-base text-ink-2">
          Code <Mono className="text-lg font-medium text-ink">{formatUserCode(code)}</Mono>
        </p>
      )}
      <p className="text-base text-ink-2">Sign in with your account first. You come back to this page with the code kept.</p>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <Button asChild variant="primary">
          <Link to={withNext("/signin", here)}>
            <LogIn aria-hidden size={16} strokeWidth={1.5} />
            Sign in
          </Link>
        </Button>
        <TextLink to={withNext("/signup", here)}>Create an account</TextLink>
      </div>
    </div>
  );
}

function TokenHasNoUser() {
  const { signOut } = useSession();
  return (
    <Notice
      tone="warn"
      title="This tab is signed in with a token"
      action={
        <Button size="sm" onClick={() => void signOut()}>
          Sign out
        </Button>
      }
    >
      A team or organisers' token has no account for the CLI to act as. Sign out of the token, then sign in with your
      email.
    </Notice>
  );
}

// Codes this tab approved, so that coming back to one reads as "already approved" rather than "unknown".
const APPROVED_KEY = "ibc-approved-device-codes";

function approvedHere(code: string): boolean {
  try {
    return (sessionStorage.getItem(APPROVED_KEY) ?? "").split(",").includes(code);
  } catch {
    return false;
  }
}

function rememberApproved(code: string): void {
  try {
    const list = (sessionStorage.getItem(APPROVED_KEY) ?? "").split(",").filter(Boolean);
    sessionStorage.setItem(APPROVED_KEY, [...list.slice(-9), code].join(","));
  } catch {
    // Without storage, a second visit says "unknown or expired", which is also true.
  }
}

function Approve({ initial }: { initial: string }) {
  const api = useApi();
  const { refresh } = useSession();
  const [, setParams] = useSearchParams();
  const input = useRef<HTMLInputElement>(null);
  const [code, setCode] = useState(initial.trim() ? formatUserCode(initial) : "");
  const [error, setError] = useState<string | undefined>();
  const [refusal, setRefusal] = useState<{ kind: DeviceRefusal; message: string } | null>(null);

  const approve = useMutation({
    mutationFn: (c: string) => api.approveDevice(c),
    onSuccess: (_, c) => rememberApproved(normalizeUserCode(c)),
    onError: (e, c) => {
      const kind = deviceRefusal(e, approvedHere(normalizeUserCode(c)));
      // The session ended while the page was open: the page turns into "sign in first", code kept.
      if (kind === "signed_out") return void refresh();
      setRefusal({ kind, message: e.message });
      input.current?.focus();
    },
  });

  function change(value: string) {
    setCode(value);
    setError(undefined);
    setRefusal(null);
    // The address keeps the code, so a reload or a sign-in detour does not lose it.
    setParams(value.trim() ? { code: value.trim() } : {}, { replace: true });
  }

  function submit(ev: FormEvent) {
    ev.preventDefault();
    if (approve.isPending) return;
    const problem = checkUserCode(code);
    setError(problem ?? undefined);
    setRefusal(null);
    if (problem) {
      input.current?.focus();
      return;
    }
    const formatted = formatUserCode(code);
    setCode(formatted);
    approve.mutate(formatted);
  }

  if (approve.isSuccess) {
    return (
      <Approved
        code={approve.variables}
        again={() => {
          approve.reset();
          change("");
        }}
      />
    );
  }

  return (
    <form noValidate onSubmit={submit} className="flex flex-col gap-4" aria-label="Approve a CLI sign-in">
      <Field label="Code" hint="Approve only a code your own terminal printed in the last 10 minutes." error={error}>
        {(c) => (
          <Input
            {...c}
            ref={input}
            name="user_code"
            autoComplete="one-time-code"
            autoCapitalize="characters"
            spellCheck={false}
            autoFocus={code === ""}
            placeholder="WDJB-MJHT"
            className="font-mono text-lg uppercase"
            aria-invalid={c["aria-invalid"] ?? (refusal?.kind === "gone" || undefined)}
            value={code}
            onChange={(e) => change(e.target.value)}
          />
        )}
      </Field>
      {refusal && <Refusal kind={refusal.kind} message={refusal.message} />}
      <ActingAs />
      <div>
        <Button type="submit" variant="primary" loading={approve.isPending}>
          Approve sign-in
        </Button>
      </div>
    </form>
  );
}

function ActingAs() {
  const { session } = useSession();
  return (
    <p className="text-base text-ink-2">
      The CLI will act as <span className="font-medium text-ink">{displayName(session)}</span>
      {session.user && <span className="text-ink-3"> ({session.user.email})</span>}.
    </p>
  );
}

function Approved({ code, again }: { code: string; again: () => void }) {
  const { session } = useSession();
  return (
    <div className="flex flex-col gap-4">
      <Notice
        tone="ok"
        title={
          <>
            Approved <Mono className="text-ink">{code}</Mono>
          </>
        }
      >
        The CLI is signed in as {displayName(session)}. Go back to the terminal; it carries on within a few seconds.
      </Notice>
      <div>
        <Button variant="ghost" onClick={again}>
          Approve another code
        </Button>
      </div>
    </div>
  );
}

function Refusal({ kind, message }: { kind: DeviceRefusal; message: string }) {
  switch (kind) {
    case "already_here":
      return (
        <Notice tone="ok" title="Already approved">
          This tab approved this code earlier, so the CLI is signed in. Go back to the terminal.
        </Notice>
      );
    case "gone":
      return (
        <Notice tone="bad" title="No sign-in is waiting for this code">
          It is mistyped, older than 10 minutes, or approved already. Compare it with your terminal, or run{" "}
          <Mono>ibc login</Mono> again for a new code.
        </Notice>
      );
    case "not_user":
      return (
        <Notice tone="bad" title="This sign-in has no account">
          {message}
        </Notice>
      );
    default:
      return (
        <Notice tone="bad" title="The server refused the approval">
          {message}
        </Notice>
      );
  }
}
