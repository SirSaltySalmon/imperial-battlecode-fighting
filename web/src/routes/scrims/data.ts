// The scrims page's server state: the team's unranked series, and a request for a new one.

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ScrimRequest } from "@/lib/api";
import { useApi } from "@/lib/app-context";
import { groupSeries } from "@/lib/format";
import { isActive } from "./model";

/** How many of the team's latest unranked games the list is built from. */
const RECENT_GAMES = 100;

export const scrimsKey = (teamId: string) => ["scrims", teamId] as const;

export function useRecentScrims(teamId: string) {
  const api = useApi();
  return useQuery({
    queryKey: scrimsKey(teamId),
    queryFn: async () => {
      const page = await api.matches({ team: teamId, kind: "unranked", limit: RECENT_GAMES });
      const series = groupSeries(page.matches);
      // A full page may end inside the oldest series: leave that one out rather than show part of it.
      return page.next !== null && series.length > 1 ? series.slice(0, -1) : series;
    },
    refetchInterval: (q) => (q.state.data?.some(isActive) ? 3000 : false),
  });
}

/** `sides` is in the API but not yet in the client's `ScrimRequest`. */
export type ScrimInput = ScrimRequest & { sides?: "a" | "b" | "alternate" };

export function useRequestScrim(teamId: string) {
  const api = useApi();
  const client = useQueryClient();
  return useMutation({
    mutationFn: (req: ScrimInput) => api.scrim(req),
    onSuccess: () => client.invalidateQueries({ queryKey: scrimsKey(teamId) }),
  });
}
