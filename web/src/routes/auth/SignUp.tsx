// /signup: display name, email and password, with the server's own rules as hints; then on to a team.

import { useMutation } from "@tanstack/react-query";
import { useRef, useState, type FormEvent } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { useApi, useSession } from "@/lib/app-context";
import { tokenStore } from "@/lib/session";
import { Button, Field, Input, Mono, Notice, Page, TextLink } from "@/ui";
import { checkSignUp, EMAIL_TAKEN, LIMITS, safeNext, signUpErrors, withNext, type FieldErrors, type SignUpField } from "./logic";
import { AlreadySignedIn, continueLabel, useFocusFirstError } from "./parts";

export function Component() {
  const [params] = useSearchParams();
  const next = safeNext(params.get("next"));
  const { session, loading } = useSession();
  const [busy, setBusy] = useState(false);
  const signedIn = !loading && session.via !== "none" && !busy;
  const after = next ?? "/team";

  return (
    <Page
      title="Create an account"
      width="form"
      description={
        signedIn ? undefined : (
          <>
            One account signs you in here and in the <Mono>ibc</Mono> CLI. You create or join a team next.
          </>
        )
      }
    >
      {signedIn ? (
        <AlreadySignedIn next={after} nextLabel={continueLabel(after)} />
      ) : (
        <>
          <SignUpForm after={after} onBusy={setBusy} disabled={loading} />
          <p className="text-base text-ink-2">
            Have an account? <TextLink to={withNext("/signin", next)}>Sign in</TextLink>.
          </p>
        </>
      )}
    </Page>
  );
}

function SignUpForm({ after, onBusy, disabled }: { after: string; onBusy: (b: boolean) => void; disabled: boolean }) {
  const api = useApi();
  const { refresh } = useSession();
  const navigate = useNavigate();
  const form = useRef<HTMLFormElement>(null);
  const [values, setValues] = useState<Values>({ display_name: "", email: "", password: "" });
  const [errors, setErrors] = useState<FieldErrors<SignUpField>>({});
  const [attempt, setAttempt] = useState(0);
  useFocusFirstError(form, attempt);

  const set = (k: SignUpField) => (e: { target: { value: string } }) => {
    setValues((v) => ({ ...v, [k]: e.target.value }));
    // An error stays until the value it is about changes.
    if (errors[k]) setErrors(({ [k]: _, ...rest }) => rest);
  };

  const register = useMutation({
    mutationFn: async () => {
      onBusy(true);
      tokenStore.clear();
      await api.register(values.email.trim(), values.password, values.display_name.trim());
      await refresh();
    },
    onSuccess: () => navigate(after, { replace: true }),
    onError: (e) => {
      onBusy(false);
      setErrors(signUpErrors(e));
      setAttempt((n) => n + 1);
    },
  });

  function submit(ev: FormEvent) {
    ev.preventDefault();
    if (register.isPending) return;
    const found = checkSignUp(values);
    setErrors(found);
    if (Object.keys(found).length > 0) {
      setAttempt((n) => n + 1);
      return;
    }
    register.mutate();
  }

  return (
    <form ref={form} noValidate onSubmit={submit} className="flex flex-col gap-4" aria-label="Create an account">
      <SignUpFields values={values} errors={errors} set={set} after={after} />
      {errors.form && <Notice tone="bad">{errors.form}</Notice>}
      <div>
        <Button type="submit" variant="primary" loading={register.isPending || register.isSuccess} disabled={disabled}>
          Create account
        </Button>
      </div>
    </form>
  );
}

type Values = Record<SignUpField, string>;

function SignUpFields({
  values,
  errors,
  set,
  after,
}: {
  values: Values;
  errors: FieldErrors<SignUpField>;
  set: (k: SignUpField) => (e: { target: { value: string } }) => void;
  after: string;
}) {
  return (
    <>
        <Field label="Display name" hint={`What your teammates see. Up to ${LIMITS.displayName.max} characters.`} error={errors.display_name}>
          {(c) => (
            <Input
              {...c}
              name="display_name"
              autoComplete="nickname"
              autoFocus
              value={values.display_name}
              onChange={set("display_name")}
            />
          )}
        </Field>
        <Field
          label="Email"
          hint="You sign in with it. It is not verified."
          error={errors.email && <EmailError text={errors.email} after={after} />}
        >
          {(c) => (
            <Input
              {...c}
              name="email"
              type="email"
              inputMode="email"
              autoComplete="email"
              autoCapitalize="none"
              spellCheck={false}
              maxLength={LIMITS.email.max}
              value={values.email}
              onChange={set("email")}
            />
          )}
        </Field>
        <Field label="Password" hint={`${LIMITS.password.min} to ${LIMITS.password.max} characters.`} error={errors.password}>
          {(c) => (
            <Input
              {...c}
              name="password"
              type="password"
              autoComplete="new-password"
              minLength={LIMITS.password.min}
              value={values.password}
              onChange={set("password")}
            />
          )}
        </Field>
    </>
  );
}

/** The email's error; when the address has an account, the way to it. */
function EmailError({ text, after }: { text: string; after: string }) {
  if (text !== EMAIL_TAKEN) return text;
  return (
    <>
      {text} <TextLink to={withNext("/signin", after === "/team" ? null : after)}>Sign in instead</TextLink>.
    </>
  );
}
