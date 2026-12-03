// The decisions of the account pages, as pure functions: where to go after signing in, what each server error
// means for the form, and the shape of a CLI sign-in code. The rules quoted here are the server's
// (docs/api/auth.md, platform/coordinator/src/accounts.rs); the pages do not add their own.

import { ApiError } from "@/lib/api";
import { formatDuration } from "@/lib/format";

/** The server's limits, shown as hints and checked before a request is sent. */
export const LIMITS = {
  password: { min: 8, max: 256 },
  displayName: { min: 1, max: 40 },
  email: { max: 254 },
} as const;

const SIGN_PAGES = ["/signin", "/signup"];

/**
 * `?next=` if it is a path on this site, else `null`. Refuses anything a browser could read as another origin
 * (`//host`, `https:`, `/\host`, control characters) and the sign-in pages themselves, which would loop.
 */
export function safeNext(raw: string | null | undefined): string | null {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//") || raw.includes("\\")) return null;
  // Browsers drop tabs and newlines from URLs, so "/\t/host" would become "//host".
  if (/[\u0000-\u001f\u007f]/.test(raw)) return null;
  const origin = "http://ibc.invalid";
  let url: URL;
  try {
    url = new URL(raw, origin);
  } catch {
    return null;
  }
  if (url.origin !== origin) return null;
  // Normalising can make a new "//": "/.//host" and "/a/..//host" both resolve to the path "//host".
  if (url.pathname.startsWith("//") || url.pathname.includes("\\")) return null;
  // Routes match regardless of case, so "/SignIn" is the sign-in page too.
  const path = url.pathname.toLowerCase();
  if (SIGN_PAGES.some((p) => path === p || path.startsWith(`${p}/`))) return null;
  return url.pathname + url.search + url.hash;
}

/** A link to `/signin` or `/signup` that keeps where the person was going. */
export function withNext(path: string, next: string | null): string {
  return next ? `${path}?next=${encodeURIComponent(next)}` : path;
}

export type SignUpField = "display_name" | "email" | "password";
export type FieldErrors<F extends string> = Partial<Record<F | "form", string>>;

/** The order the fields appear in, so focus goes to the first one in error. */
export const SIGN_UP_FIELDS: readonly SignUpField[] = ["display_name", "email", "password"];

/** Whether an email has the shape the server accepts (`accounts::normalize_email`). */
export function emailShapeOk(email: string): boolean {
  const e = email.trim().toLowerCase();
  const at = e.indexOf("@");
  if (at <= 0) return false;
  const domain = e.slice(at + 1);
  return (
    domain.includes(".") &&
    !domain.startsWith(".") &&
    !domain.endsWith(".") &&
    !domain.includes("@") &&
    // The server counts bytes of UTF-8.
    new TextEncoder().encode(e).length <= LIMITS.email.max &&
    !/[\s\u0000-\u001f\u007f-\u009f]/.test(e)
  );
}

const chars = (s: string) => [...s].length;

/** What the server would refuse in a sign-up, before asking it. Empty when the form may be sent. */
export function checkSignUp(v: { display_name: string; email: string; password: string }): FieldErrors<SignUpField> {
  const errors: FieldErrors<SignUpField> = {};
  const name = v.display_name.trim();
  if (name === "") errors.display_name = "Enter the name your team will see.";
  else if (chars(name) > LIMITS.displayName.max || /[\u0000-\u001f\u007f-\u009f]/.test(name))
    errors.display_name = `Use 1 to ${LIMITS.displayName.max} printable characters.`;
  if (v.email.trim() === "") errors.email = "Enter your email address.";
  else if (!emailShapeOk(v.email)) errors.email = "This is not an email address. It needs a name, an @ and a domain.";
  const n = chars(v.password);
  if (n === 0) errors.password = "Choose a password.";
  else if (n < LIMITS.password.min) errors.password = `Use at least ${LIMITS.password.min} characters; this has ${n}.`;
  else if (n > LIMITS.password.max) errors.password = `Use at most ${LIMITS.password.max} characters.`;
  return errors;
}

export const EMAIL_TAKEN = "An account with this email already exists.";

/** Where a refused sign-up belongs: the field the server named, or the form. */
export function signUpErrors(e: unknown): FieldErrors<SignUpField> {
  if (!(e instanceof ApiError)) return { form: e instanceof Error ? e.message : String(e) };
  if (e.code === "email_taken") return { email: EMAIL_TAKEN };
  if (e.status === 400) {
    // The server says `bad_request` for all three; its message names the value.
    const msg = e.message.toLowerCase();
    if (msg.includes("email")) return { email: sentence(e.message) };
    if (msg.includes("password")) return { password: sentence(e.message) };
    if (msg.includes("display name")) return { display_name: sentence(e.message) };
  }
  if (e.status === 429) {
    const wait = e.retryAfter !== null ? `in ${nbsp(formatDuration(e.retryAfter))}` : "later";
    return { form: `Too many requests reached the server. Try again ${wait}.` };
  }
  return { form: `The server refused the sign-up: ${sentence(e.message)}` };
}

export type SignInField = "email" | "password";

export function checkSignIn(v: { email: string; password: string }): FieldErrors<SignInField> {
  const errors: FieldErrors<SignInField> = {};
  if (v.email.trim() === "") errors.email = "Enter your email address.";
  if (v.password === "") errors.password = "Enter your password.";
  return errors;
}

/** A refused sign-in, said so the person knows what to do next. */
export function signInErrors(e: unknown): FieldErrors<SignInField> {
  if (!(e instanceof ApiError)) return { form: e instanceof Error ? e.message : String(e) };
  switch (e.code) {
    case "invalid_credentials":
      // The server does not say which of the two is wrong, on purpose.
      return { form: "The email or the password is wrong. Check both and try again." };
    case "rate_limited":
      return { form: rateLimitedText(e) };
    case "banned":
      return { form: "This account is banned, so it cannot sign in. Ask an organiser if you think that is a mistake." };
    default:
      return { form: `The server refused the sign-in: ${sentence(e.message)}` };
  }
}

function rateLimitedText(e: ApiError): string {
  const wait = e.retryAfter !== null ? `in ${nbsp(formatDuration(e.retryAfter))}` : "later";
  return `Too many failed sign-ins for this email. Try again ${wait}.`;
}

/** The token form's refusal: the server knows no such token. */
export function tokenError(e: unknown): string {
  if (e instanceof ApiError && (e.status === 401 || e.status === 403))
    return `The server does not accept this token (${e.message}). Copy it again, whole.`;
  return e instanceof Error ? e.message : String(e);
}

/** A no-break space keeps "13 min" on one line. */
function nbsp(s: string): string {
  return s.replace(/ /g, "\u00a0");
}

function sentence(s: string): string {
  const t = s.trim();
  if (t === "") return t;
  const first = t.charAt(0).toUpperCase() + t.slice(1);
  return /[.!?]$/.test(first) ? first : `${first}.`;
}

// ---- CLI sign-in codes ----

/** A user code is eight consonants, `ABCD-EFGH`; the server takes it in any case, with or without the dash. */
export function normalizeUserCode(raw: string): string {
  // Only the separators go; anything else stays, so a stray character is refused rather than dropped.
  return raw.toUpperCase().replace(/[\s-]/g, "");
}

/** `wdjbmjht` → `WDJB-MJHT`, for showing and sending. Unchanged if it is not eight letters. */
export function formatUserCode(raw: string): string {
  const c = normalizeUserCode(raw);
  return c.length === 8 ? `${c.slice(0, 4)}-${c.slice(4)}` : raw.trim().toUpperCase();
}

export function checkUserCode(raw: string): string | null {
  const c = normalizeUserCode(raw);
  if (c === "") return "Enter the code your terminal printed after ibc login.";
  if (c.length !== 8 || /[^BCDFGHJKLMNPQRSTVWXZ]/.test(c)) return "A code is eight letters, like WDJB-MJHT. Check it against your terminal.";
  return null;
}

export type DeviceRefusal = "gone" | "already_here" | "not_user" | "signed_out" | "other";

/** Why an approval was refused. `approvedHere`: this tab approved the same code before. */
export function deviceRefusal(e: unknown, approvedHere: boolean): DeviceRefusal {
  if (!(e instanceof ApiError)) return "other";
  if (e.status === 404) return approvedHere ? "already_here" : "gone";
  if (e.code === "user_required") return "not_user";
  if (e.status === 401) return "signed_out";
  return "other";
}
