import { describe, expect, it } from "vitest";
import { ApiError } from "../src/lib/api";
import {
  checkSignIn,
  checkSignUp,
  checkUserCode,
  deviceRefusal,
  EMAIL_TAKEN,
  emailShapeOk,
  formatUserCode,
  normalizeUserCode,
  safeNext,
  signInErrors,
  signUpErrors,
  tokenError,
  withNext,
} from "../src/routes/auth/logic";

describe("safeNext", () => {
  it("keeps a path on this site, with its query and hash", () => {
    expect(safeNext("/team")).toBe("/team");
    expect(safeNext("/device?code=WDJB-MJHT")).toBe("/device?code=WDJB-MJHT");
    expect(safeNext("/matches/abc#g2")).toBe("/matches/abc#g2");
  });

  it("refuses anything that could leave the site", () => {
    for (const bad of [
      "//evil.example",
      "///evil.example",
      "https://evil.example",
      "javascript:alert(1)",
      "/\\evil.example",
      "/.//evil.example",
      "/a/..//evil.example",
      "\\\\evil.example",
      "/\t/evil.example",
      "/\n/evil.example",
      "evil.example",
      "",
      null,
      undefined,
    ]) {
      expect(safeNext(bad), String(bad)).toBeNull();
    }
  });

  it("refuses the sign-in pages, which would loop", () => {
    expect(safeNext("/signin")).toBeNull();
    expect(safeNext("/signup?next=/team")).toBeNull();
    expect(safeNext("/SignIn")).toBeNull();
    expect(safeNext("/signing-rules")).toBe("/signing-rules");
  });

  it("builds links that carry it", () => {
    expect(withNext("/signin", "/device?code=WDJB-MJHT")).toBe("/signin?next=%2Fdevice%3Fcode%3DWDJB-MJHT");
    expect(withNext("/signup", null)).toBe("/signup");
  });
});

describe("sign-up checks", () => {
  const ok = { display_name: "Ada", email: "ada@example.test", password: "12345678" };

  it("passes a form the server would take", () => {
    expect(checkSignUp(ok)).toEqual({});
    expect(checkSignUp({ ...ok, display_name: "x".repeat(40), password: "p".repeat(256) })).toEqual({});
  });

  it("names each field the server would refuse", () => {
    expect(Object.keys(checkSignUp({ display_name: " ", email: "", password: "" }))).toEqual(["display_name", "email", "password"]);
    expect(checkSignUp({ ...ok, password: "1234567" }).password).toMatch(/at least 8.*has 7/);
    expect(checkSignUp({ ...ok, password: "p".repeat(257) }).password).toMatch(/at most 256/);
    expect(checkSignUp({ ...ok, display_name: "x".repeat(41) }).display_name).toMatch(/1 to 40/);
    expect(checkSignUp({ ...ok, email: "ada" }).email).toBeDefined();
    expect(checkSignUp({ ...ok, display_name: "Ada\u0085" }).display_name).toBeDefined();
  });

  it("counts characters, not UTF-16 units", () => {
    expect(checkSignUp({ ...ok, password: "🔑🔑🔑🔑🔑🔑🔑🔑" })).toEqual({});
  });

  it("checks an email the way the server does", () => {
    expect(emailShapeOk(" Ada@Example.test ")).toBe(true);
    expect(emailShapeOk(`${"é".repeat(125)}@example.test`)).toBe(false);
    for (const bad of ["@example.test", "ada@example", "ada@.example.test", "ada@example.test.", "a da@example.test", "a@b@c.test"]) {
      expect(emailShapeOk(bad), bad).toBe(false);
    }
  });

  it("puts the server's refusals next to the field they name", () => {
    expect(signUpErrors(new ApiError(409, "email_taken", "email already registered", null))).toEqual({ email: EMAIL_TAKEN });
    expect(signUpErrors(new ApiError(400, "bad_request", "a password has 8 to 256 characters", null))).toEqual({
      password: "A password has 8 to 256 characters.",
    });
    expect(signUpErrors(new ApiError(400, "bad_request", "that is not an email address", null)).email).toBeDefined();
    expect(signUpErrors(new ApiError(400, "bad_request", "a display name has 1 to 40 printable characters", null)).display_name).toBeDefined();
    expect(signUpErrors(new ApiError(403, "registration_closed", "sign-up is closed", null))).toEqual({
      form: "The server refused the sign-up: Sign-up is closed.",
    });
  });
});

describe("sign-in errors", () => {
  it("asks for both fields", () => {
    expect(checkSignIn({ email: "", password: "" })).toEqual({ email: expect.any(String), password: expect.any(String) });
    expect(checkSignIn({ email: "a@b.test", password: "x" })).toEqual({});
  });

  it("says what each refusal means", () => {
    expect(signInErrors(new ApiError(401, "invalid_credentials", "invalid credentials", null)).form).toMatch(/email or the password is wrong/);
    expect(signInErrors(new ApiError(403, "banned", "this account is banned", null)).form).toMatch(/banned/);
    expect(signInErrors(new ApiError(500, "internal", "database is locked", null)).form).toMatch(/Database is locked\.$/);
  });

  it("does not blame failed sign-ins for a refused sign-up", () => {
    expect(signUpErrors(new ApiError(429, "rate_limited", "slow down", 30)).form).toBe("Too many requests reached the server. Try again in 30\u00a0s.");
  });

  it("gives the wait of a 429", () => {
    expect(signInErrors(new ApiError(429, "rate_limited", "too many", 840)).form).toBe("Too many failed sign-ins for this email. Try again in 14\u00a0min.");
    expect(signInErrors(new ApiError(429, "rate_limited", "too many", null)).form).toMatch(/Try again later\.$/);
  });

  it("explains a token the server does not know", () => {
    expect(tokenError(new ApiError(401, "unauthorized", "unknown token", null))).toMatch(/does not accept this token \(unknown token\)/);
  });
});

describe("CLI sign-in codes", () => {
  it("accepts any case, with or without the dash", () => {
    expect(normalizeUserCode("wdjb-mjht")).toBe("WDJBMJHT");
    expect(formatUserCode(" wdjbmjht ")).toBe("WDJB-MJHT");
    expect(formatUserCode("wdj")).toBe("WDJ");
    expect(checkUserCode("wdjb mjht")).toBeNull();
  });

  it("refuses what the server never issues", () => {
    expect(checkUserCode("")).toMatch(/Enter the code/);
    expect(checkUserCode("WDJB-MJH")).toMatch(/eight letters/);
    expect(checkUserCode("WDJB-MJHA")).toMatch(/eight letters/);
    expect(checkUserCode("WDJB-MJHY")).toMatch(/eight letters/);
    expect(checkUserCode("WDJB-MJHT1")).toMatch(/eight letters/);
    expect(checkUserCode("WDJB-MJH0")).toMatch(/eight letters/);
  });

  it("tells unknown from approved-in-this-tab", () => {
    const gone = new ApiError(404, "not_found", "no pending sign-in", null);
    expect(deviceRefusal(gone, false)).toBe("gone");
    expect(deviceRefusal(gone, true)).toBe("already_here");
    expect(deviceRefusal(new ApiError(401, "unauthorized", "x", null), false)).toBe("signed_out");
    expect(deviceRefusal(new ApiError(403, "user_required", "x", null), false)).toBe("not_user");
    expect(deviceRefusal(new Error("network"), false)).toBe("other");
  });
});
