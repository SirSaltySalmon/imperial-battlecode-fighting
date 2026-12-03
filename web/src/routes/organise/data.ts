// The console's server state: one query per organisers' call, and the writes, with what each invalidates.
// The console is watched during an event, so the health reads refresh themselves.

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useApi, useSession } from "@/lib/app-context";
import type { AdminOverview, AdminTeam, AuditEntry, Flag, Job, LiftResult, Sanction, SanctionResult, UserBanResult, Worker } from "./types";

export const okeys = {
  all: ["organise"] as const,
  overview: ["organise", "overview"] as const,
  flags: ["organise", "flags"] as const,
  sanctions: ["organise", "sanctions"] as const,
  teams: ["organise", "teams"] as const,
  audit: (before: number | null) => ["organise", "audit", before] as const,
  workers: ["organise", "workers"] as const,
  dead: ["organise", "dead"] as const,
  job: (id: string) => ["organise", "job", id] as const,
};

/** Organisers' reads run only for an organiser: the pages call them above their guard. */
function useIsOrganiser(): boolean {
  return useSession().session.isAdmin;
}

/** How often the health reads refresh while the page is open. */
export const REFRESH_MS = 10_000;

export function useOverview() {
  const api = useApi();
  const enabled = useIsOrganiser();
  return useQuery({
    enabled, queryKey: okeys.overview, queryFn: () => api.request<AdminOverview>("GET", "admin/overview"), refetchInterval: REFRESH_MS, staleTime: 0 });
}

export function useFlags() {
  const api = useApi();
  const enabled = useIsOrganiser();
  return useQuery({
    enabled,
    queryKey: okeys.flags,
    queryFn: async () => (await api.request<{ flags: Flag[] }>("GET", "admin/flags")).flags,
    refetchInterval: 30_000,
  });
}

export function useSanctions() {
  const api = useApi();
  const enabled = useIsOrganiser();
  return useQuery({
    enabled, queryKey: okeys.sanctions, queryFn: async () => (await api.request<{ sanctions: Sanction[] }>("GET", "admin/sanctions")).sanctions });
}

export function useAdminTeams() {
  const api = useApi();
  const enabled = useIsOrganiser();
  return useQuery({
    enabled, queryKey: okeys.teams, queryFn: async () => (await api.request<{ teams: AdminTeam[] }>("GET", "admin/teams")).teams });
}

export const AUDIT_PAGE = 100;

export function useAudit(before: number | null) {
  const api = useApi();
  const enabled = useIsOrganiser();
  return useQuery({
    enabled,
    queryKey: okeys.audit(before),
    queryFn: async () => (await api.request<{ entries: AuditEntry[] }>("GET", "admin/audit", { query: { limit: AUDIT_PAGE, before } })).entries,
    // The newest page grows while the console is open; older pages never change.
    refetchInterval: before === null ? 30_000 : false,
  });
}

export function useWorkers() {
  const api = useApi();
  const enabled = useIsOrganiser();
  return useQuery({
    enabled, queryKey: okeys.workers, queryFn: async () => (await api.request<{ workers: Worker[] }>("GET", "admin/workers")).workers, refetchInterval: REFRESH_MS, staleTime: 0 });
}

export function useDeadJobs() {
  const api = useApi();
  const enabled = useIsOrganiser();
  return useQuery({
    enabled, queryKey: okeys.dead, queryFn: async () => (await api.request<{ jobs: Job[] }>("GET", "admin/dead")).jobs, refetchInterval: REFRESH_MS, staleTime: 0 });
}

export function useJob(id: string) {
  const api = useApi();
  const enabled = useIsOrganiser();
  return useQuery({
    enabled, queryKey: okeys.job(id), queryFn: () => api.request<Job>("GET", `admin/jobs/${encodeURIComponent(id)}`) });
}

/** Give a dead job another round of attempts. */
export function useRequeue() {
  const api = useApi();
  const client = useQueryClient();
  return useMutation({
    mutationFn: (jobId: string) => api.request<Record<string, never>>("POST", `admin/jobs/${encodeURIComponent(jobId)}/requeue`),
    onSettled: (_d, _e, jobId) => {
      void client.invalidateQueries({ queryKey: okeys.dead });
      void client.invalidateQueries({ queryKey: okeys.workers });
      void client.invalidateQueries({ queryKey: ["organise", "audit"] });
      void client.invalidateQueries({ queryKey: okeys.overview });
      void client.invalidateQueries({ queryKey: okeys.job(jobId) });
    },
  });
}

export type TeamAction = { kind: "suspend"; team: string; reason: string; until?: string } | { kind: "ban"; team: string; reason: string } | { kind: "lift"; team: string; reason?: string };

export type TeamActionResult = { kind: "suspend" | "ban"; result: SanctionResult } | { kind: "lift"; result: LiftResult };

/** Suspend, ban or lift. `team` is an id (or a name: the server takes either). */
export function useTeamAction() {
  const api = useApi();
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (a: TeamAction): Promise<TeamActionResult> => {
      const path = (verb: string) => `admin/teams/${encodeURIComponent(a.team)}/${verb}`;
      if (a.kind === "lift") {
        const json = a.reason?.trim() ? { reason: a.reason.trim() } : {};
        return { kind: "lift", result: await api.request<LiftResult>("POST", path("unban"), { json }) };
      }
      const json = a.kind === "suspend" ? { reason: a.reason.trim(), until: a.until?.trim() || undefined } : { reason: a.reason.trim() };
      return { kind: a.kind, result: await api.request<SanctionResult>("POST", path(a.kind), { json }) };
    },
    onSettled: () => {
      void client.invalidateQueries({ queryKey: okeys.sanctions });
      void client.invalidateQueries({ queryKey: okeys.overview });
      void client.invalidateQueries({ queryKey: okeys.flags });
      void client.invalidateQueries({ queryKey: ["organise", "audit"] });
    },
  });
}

export type UserAction = { kind: "ban" | "unban"; user: string; reason?: string };

/** Ban or unban an account, by id or email. */
export function useUserAction() {
  const api = useApi();
  const client = useQueryClient();
  return useMutation({
    mutationFn: (a: UserAction) => {
      const json = a.reason?.trim() ? { reason: a.reason.trim() } : {};
      return api.request<UserBanResult>("POST", `admin/users/${encodeURIComponent(a.user.trim())}/${a.kind}`, { json });
    },
    onSettled: () => void client.invalidateQueries({ queryKey: ["organise", "audit"] }),
  });
}
