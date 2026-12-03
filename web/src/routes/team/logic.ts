// The team page's decisions, without React: which field an error belongs to, the order of members, and what
// leaving does. The server's rules are in docs/api/auth.md.

import { ApiError, type Member } from "@/lib/api";
import { errorText } from "@/lib/format";

/** `IBC_TEAM_MAX` as the coordinator ships it; the API does not report the configured value. */
export const TEAM_MAX = 4;

/** One account can create this many teams over its lifetime (403 `team_limit`). */
export const TEAMS_PER_ACCOUNT = 3;

const NAME = /^[A-Za-z0-9_.-]{1,40}$/;

/** The server's team name rule, checked before sending so the person sees it at once. Null when valid. */
export function teamNameProblem(name: string): string | null {
  if (name.length === 0) return "Give the team a name.";
  if (name.length > 40) return `${name.length} characters; the limit is 40.`;
  if (!NAME.test(name)) return "Only letters, digits and the characters _ . - are allowed; no spaces.";
  return null;
}

/** What to show under the create form's name field after the server refused it. */
export function createErrorText(e: unknown, name: string): string {
  if (e instanceof ApiError) {
    if (e.code === "team_exists") return `A team named ${name} already exists. Pick another name, or ask its members for their join code.`;
    if (e.code === "team_limit") return `An account can create at most ${TEAMS_PER_ACCOUNT} teams, and this one has. Join a team with its code instead.`;
    if (e.code === "already_in_team") return `${errorText(e)}.`;
  }
  return errorText(e);
}

/** What to show under the join form's code field after the server refused it. */
export function joinErrorText(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.status === 404) return "No team has this join code. Check it with your teammate; it changes when someone rotates it.";
    if (e.code === "team_full") return `${capitalise(e.message)}, the most a team can have. Someone has to leave before you can join.`;
  }
  return errorText(e);
}

/** A join code as the server stores it: trimmed and upper case (it accepts either). */
export function normaliseJoinCode(code: string): string {
  return code.trim().toUpperCase();
}

/** The owner first, then you, then the rest by name. */
export function sortMembers(members: readonly Member[], me: string | null): Member[] {
  const rank = (m: Member) => (m.role === "owner" ? 0 : m.user_id === me ? 1 : 2);
  return [...members].sort((a, b) => rank(a) - rank(b) || a.display_name.localeCompare(b.display_name));
}

/** What leaving does to this team, for the confirmation. */
export function leaveConsequences(team: string, members: readonly Member[], me: string | null): string[] {
  const others = members.filter((m) => m.user_id !== me).length;
  const lines = [
    `The team token is replaced, so every copy of it stops working, in the CLI and in CI alike.`,
    others === 0
      ? `You are its last member. ${team} keeps its versions, rating and matches with nobody in it; anyone with the join code can still join it.`
      : `${team} keeps its versions, rating and matches, and its ${others === 1 ? "other member stays" : `${others} other members stay`}.`,
    `To come back you need the join code, which may have been rotated by then.`,
  ];
  return lines;
}

function capitalise(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
