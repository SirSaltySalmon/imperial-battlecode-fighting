// Queries that more than one area reads, so they share one cache entry and one request. A query only one
// area needs lives in that area's folder, with a key that starts with the area's name.

import { QueryClient, useQuery } from "@tanstack/react-query";
import { ApiError, type TournamentList } from "./api";
import { useApi, useSession } from "./app-context";

/** The cache keys of the shared queries, for invalidating after a write (`client.invalidateQueries({ queryKey: keys.ladder })`). */
export const keys = {
  ladder: ["ladder"] as const,
  team: ["team"] as const,
  tournaments: ["tournaments"] as const,
  tournament: (id: string) => ["tournaments", id] as const,
  patch: ["patch"] as const,
  config: ["config"] as const,
};

export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 15_000,
        // A 4xx will not get better by asking again; a network error or a 5xx might.
        retry: (failures, error) => !(error instanceof ApiError && error.status < 500) && failures < 2,
      },
    },
  });
}

export function useLadder() {
  const api = useApi();
  return useQuery({ queryKey: keys.ladder, queryFn: () => api.ladder() });
}

/** The signed-in team's live version and its standing with the current patch. Disabled without a team. */
export function useTeamInfo() {
  const api = useApi();
  const { session } = useSession();
  return useQuery({
    queryKey: keys.team,
    enabled: session.team !== null,
    queryFn: async () => {
      const t = await api.team();
      if ("admin" in t) throw new ApiError(403, "no_team", "the organisers' token belongs to no team", null);
      return t;
    },
  });
}

/** `refetchInterval`: for a page that follows a running tournament; false or absent, the list is fetched once. */
export function useTournaments(opts: { refetchInterval?: number | false | ((list: TournamentList | undefined) => number | false) } = {}) {
  const api = useApi();
  const every = opts.refetchInterval;
  return useQuery({
    queryKey: keys.tournaments,
    queryFn: () => api.tournaments(),
    refetchInterval: typeof every === "function" ? (q) => every(q.state.data) : every,
  });
}

export function usePatch() {
  const api = useApi();
  return useQuery({ queryKey: keys.patch, queryFn: () => api.patch(), staleTime: 5 * 60_000 });
}

export function useServerConfig() {
  const api = useApi();
  return useQuery({ queryKey: keys.config, queryFn: () => api.config(), staleTime: Infinity });
}
