// /signin: email and password, and, out of the way, a token pasted for this tab (organisers, development).

import { useMutation } from "@tanstack/react-query";
import { ChevronDown } from "lucide-react";
import { useRef, useState, type FormEvent } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { ApiError } from "@/lib/api";
import { useApi, useSession } from "@/lib/app-context";
import { cn } from "@/lib/cn";
import { tokenStore } from "@/lib/session";
import { Button, Collapse, Field, Input, Notice, Page, TextLink } from "@/ui";
import { checkSignIn, safeNext, signInErrors, tokenError, withNext, type FieldErrors, type SignInField } from "./logic";
import { AlreadySignedIn, continueLabel, useFocusFirstError } from "./parts";

export function Component() {
  const [params] = useSearchParams();
  const next = safeNext(params.get("next"));
  const { session, loading } = useSession();
  // Once a sign-in starts, this page stays the form until it has navigated away, rather than flashing
  // "already signed in" between the session refresh and the navigation.
  const [busy, setBusy] = useState(false);
  const signedIn = !loading && session.via !== "none" && !busy;

  return (
    <Page title="Sign in" width="form">
      {signedIn ? (
        <AlreadySignedIn next={next ?? "/"} nextLabel={continueLabel(next ?? "/")} />
      ) : (
        <>
          <PasswordForm next={next} onBusy={setBusy} disabled={loading} />
          <p className="text-base text-ink-2">
            No account yet? <TextLink to={withNext("/signup", next)}>Create one</TextLink>.
          </p>
          <TokenSignIn next={next} onBusy={setBusy} />
        </>
      )}
    </Page>
  );
}

function PasswordForm({ next, onBusy, disabled }: { next: string | null; onBusy: (b: boolean) => void; disabled: boolean }) {
  const api = useApi();
  const { refresh } = useSession();
  const navigate = useNavigate();
  const form = useRef<HTMLFormElement>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<FieldErrors<SignInField>>({});
  // The server does not say which of the two is wrong; the password is the likelier, so focus goes there.
  const [wrong, setWrong] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useFocusFirstError(form, attempt);

  const signIn = useMutation({
    mutationFn: async () => {
      onBusy(true);
      // A token pasted earlier in this tab would win over the new cookie.
      tokenStore.clear();
      await api.login(email.trim(), password);
      await refresh();
    },
    onSuccess: () => navigate(next ?? "/", { replace: true }),
    onError: (e) => {
      onBusy(false);
      setErrors(signInErrors(e));
      setWrong(e instanceof ApiError && e.code === "invalid_credentials");
      setAttempt((n) => n + 1);
    },
  });

  function submit(ev: FormEvent) {
    ev.preventDefault();
    if (signIn.isPending) return;
    const found = checkSignIn({ email, password });
    setErrors(found);
    setWrong(false);
    if (Object.keys(found).length > 0) {
      setAttempt((n) => n + 1);
      return;
    }
    signIn.mutate();
  }

  return (
    <form ref={form} noValidate onSubmit={submit} className="flex flex-col gap-4">
      <Field label="Email" error={errors.email}>
        {(c) => (
          <Input
            {...c}
            name="email"
            type="email"
            inputMode="email"
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            autoFocus
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        )}
      </Field>
      <Field label="Password" error={errors.password}>
        {(c) => (
          <Input
            {...c}
            name="password"
            type="password"
            autoComplete="current-password"
            aria-invalid={c["aria-invalid"] ?? (wrong || undefined)}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        )}
      </Field>
      {errors.form && <Notice tone="bad">{errors.form}</Notice>}
      <div>
        <Button type="submit" variant="primary" loading={signIn.isPending || signIn.isSuccess} disabled={disabled}>
          Sign in
        </Button>
      </div>
    </form>
  );
}

function TokenSignIn({ next, onBusy }: { next: string | null; onBusy: (b: boolean) => void }) {
  const { useToken } = useSession();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [token, setToken] = useState("");
  const [error, setError] = useState<string | undefined>();
  const input = useRef<HTMLInputElement>(null);

  const use = useMutation({
    mutationFn: async () => {
      onBusy(true);
      await useToken(token.trim());
    },
    onSuccess: () => navigate(next ?? "/", { replace: true }),
    onError: (e) => {
      onBusy(false);
      setError(tokenError(e));
      input.current?.focus();
    },
  });

  function submit(ev: FormEvent) {
    ev.preventDefault();
    if (use.isPending) return;
    if (token.trim() === "") {
      setError("Paste a token first.");
      input.current?.focus();
      return;
    }
    setError(undefined);
    use.mutate();
  }

  return (
    <section className="border-t border-line pt-4">
      <button
        type="button"
        aria-expanded={open}
        aria-controls="token-signin"
        onClick={() => setOpen((o) => !o)}
        className="-mx-1 inline-flex items-center gap-1.5 rounded-sm px-1 text-base text-ink-2 hover:text-ink"
      >
        Sign in with a token instead
        <ChevronDown aria-hidden size={16} strokeWidth={1.5} className={cn("text-ink-3 transition-transform duration-120 ease-out", open && "rotate-180")} />
      </button>
      <Collapse open={open}>
        <form id="token-signin" noValidate onSubmit={submit} className="flex flex-col gap-4 pt-3" aria-label="Sign in with a token">
          <p className="text-base text-ink-3">
            For organisers and development: a team, user or organisers' token, kept for this browser tab only.
          </p>
          <Field label="Token" error={error}>
            {(c) => (
              <Input
                {...c}
                ref={input}
                name="token"
                type="password"
                autoComplete="off"
                spellCheck={false}
                className="font-mono"
                value={token}
                onChange={(e) => setToken(e.target.value)}
              />
            )}
          </Field>
          <div>
            <Button type="submit" loading={use.isPending || use.isSuccess}>
              Use token
            </Button>
          </div>
        </form>
      </Collapse>
    </section>
  );
}
