// The submissions page's server state: the team's versions, an upload and making a version live. Every write
// refreshes the versions and `GET team`, whose live version the context bar and other pages read too.

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Language } from "@/lib/api";
import { useApi } from "@/lib/app-context";
import { keys } from "@/lib/queries";
import { isValidating, type Version } from "./model";

export const versionsKey = ["submissions", "versions"] as const;

export function useVersions() {
  const api = useApi();
  return useQuery({
    queryKey: versionsKey,
    queryFn: async () => (await api.submissions()) as Version[],
    refetchInterval: (q) => (isValidating(q.state.data) ? 2000 : false),
  });
}

function useRefreshTeam() {
  const client = useQueryClient();
  return () => Promise.all([client.invalidateQueries({ queryKey: versionsKey }), client.invalidateQueries({ queryKey: keys.team })]);
}

export interface UploadInput {
  file: File;
  language: Language;
  live: boolean;
  note: string;
}

export function useUpload() {
  const api = useApi();
  const refresh = useRefreshTeam();
  return useMutation({
    mutationFn: (u: UploadInput) => api.upload(u.file, u.language, u.live, u.note),
    // A module that fails validation is still stored, as a rejected version: refresh either way.
    onSettled: refresh,
  });
}

export function useMakeLive() {
  const api = useApi();
  const refresh = useRefreshTeam();
  return useMutation({
    mutationFn: (id: string) => api.setLive(id),
    onSettled: refresh,
  });
}
