// The matches area's own queries. Keys start with "matches", so nothing outside the area shares them.

import { useQuery } from "@tanstack/react-query";
import { ApiError, toApiError, type Match, type Series } from "@/lib/api";
import { useApi } from "@/lib/app-context";
import { tokenStore } from "@/lib/session";
import { exactSeed, isClosed, isPending, needsPolling, POLL_MS, seriesPage, toQuery, type ListParams } from "./lib";

/** `GET matches/{id}`: a match with the runner's summary (and, for organisers, the job's error). */
export interface MatchDetail extends Match {
  /** The 64-bit seed, exact. */
  seedText: string;
  summary?: {
    engine_version?: string;
    ruleset_hash?: string;
    wasmtime_version?: string;
    game?: { end?: string; turns?: number; hp?: [number, number] };
  } | null;
  error?: string | null;
}

/** `GET series/{id}`, with the field the client's type leaves out. */
export interface SeriesDetail extends Series {
  /** Whether the series changed ratings. */
  rated?: boolean;
}

export const matchKeys = {
  list: (p: ListParams) => ["matches", "list", p.team, p.kind, p.before] as const,
  match: (id: string) => ["matches", "match", id] as const,
  series: (id: string) => ["matches", "series", id] as const,
};

/** One page of the list, grouped into series. Asks again while a game on it is queued or running. */
export function useMatchList(p: ListParams) {
  const api = useApi();
  return useQuery({
    queryKey: matchKeys.list(p),
    queryFn: async () => seriesPage(await api.matches(toQuery(p))),
    refetchInterval: (q) => (q.state.data && needsPolling(q.state.data.series.flatMap((s) => s.matches)) ? POLL_MS : false),
  });
}

export function useSeries(id: string | undefined) {
  const api = useApi();
  return useQuery({
    queryKey: matchKeys.series(id ?? ""),
    enabled: !!id,
    queryFn: (): Promise<SeriesDetail> => api.series(id!),
    // Until the server closes it: after the last game, a series still waits for its verifications.
    refetchInterval: (q) => (q.state.data && (needsPolling(q.state.data.matches) || !isClosed(q.state.data.state)) ? POLL_MS : false),
  });
}

/**
 * One match. Read as text rather than through `api.match`, because the seed is a 64-bit integer that
 * `JSON.parse` rounds; the client's own headers are repeated here (the bearer token of the tab, if any).
 */
export async function fetchMatch(id: string, doFetch: typeof fetch = fetch, token = tokenStore.get()): Promise<MatchDetail> {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await doFetch(`/v1/matches/${encodeURIComponent(id)}`, { headers, credentials: "same-origin" });
  const text = await res.text();
  if (!res.ok) throw toApiError(res.status, res.headers.get("Retry-After"), text);
  let m: Omit<MatchDetail, "seedText">;
  try {
    m = JSON.parse(text);
  } catch {
    throw new ApiError(res.status, "bad_response", `the server answered matches/${id} with something that is not JSON`, null);
  }
  return { ...m, seedText: exactSeed(text) ?? String(m.seed) };
}

export function useMatch(id: string | undefined) {
  return useQuery({
    queryKey: matchKeys.match(id ?? ""),
    enabled: !!id,
    queryFn: () => fetchMatch(id!),
    refetchInterval: (q) => (q.state.data && isPending(q.state.data.state) ? POLL_MS : false),
  });
}
