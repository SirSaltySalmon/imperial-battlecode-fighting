// The tournament as its organisers see it, and the calls that move it on.

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Tournament } from "@/lib/api";
import { useApi } from "@/lib/app-context";
import { keys } from "@/lib/queries";

/** Polls every few seconds while `poll` says the tournament can change by itself. */
export function useOrganiserTournament(id: string, poll: (t: Tournament) => boolean) {
  const api = useApi();
  return useQuery({
    queryKey: keys.tournament(id),
    queryFn: () => api.tournament(id),
    staleTime: 0,
    refetchInterval: (q) => (q.state.data && poll(q.state.data) ? 4000 : false),
  });
}

/** A write that answers with the tournament: the answer replaces the cached one, and the list is refreshed. */
export function useTournamentWrite<V>(id: string, call: (v: V) => Promise<Tournament>) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: call,
    onSuccess: (t) => {
      client.setQueryData(keys.tournament(id), t);
      void client.invalidateQueries({ queryKey: keys.tournaments, exact: true });
    },
    // A refusal usually means the page is behind: fetch where the tournament really is.
    onError: () => void client.invalidateQueries({ queryKey: keys.tournament(id) }),
  });
}
