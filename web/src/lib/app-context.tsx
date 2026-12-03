// The API client and the session, for any component: `useApi()` and `useSession()`.

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createContext, useCallback, useContext, useMemo, type ReactNode } from "react";
import { Api, ApiError } from "./api";
import { loadSession, SIGNED_OUT, tokenStore, type Session } from "./session";

const ApiContext = createContext<Api | null>(null);

export function useApi(): Api {
  const api = useContext(ApiContext);
  if (!api) throw new Error("useApi outside AppProviders");
  return api;
}

export interface SessionState {
  session: Session;
  /** The first `GET me` has not answered yet: do not decide "signed out" from `session` while this is true. */
  loading: boolean;
  /** Could not ask the server who is signed in. */
  error: unknown;
  /** Ask again, after signing in or a change to the team; every cached answer is dropped, since most depend on
   * who is asking. */
  refresh(): Promise<void>;
  /** Sign in for this tab with a pasted token (organisers and development). */
  useToken(token: string): Promise<void>;
  signOut(): Promise<void>;
}

const SessionContext = createContext<SessionState | null>(null);

export function useSession(): SessionState {
  const s = useContext(SessionContext);
  if (!s) throw new Error("useSession outside AppProviders");
  return s;
}

export const SESSION_KEY = ["session"] as const;

function SessionProvider({ children }: { children: ReactNode }) {
  const api = useApi();
  const client = useQueryClient();
  // A token kept from earlier that the server no longer accepts is dropped, and the cookie (if any) decides.
  const load = useCallback(async () => {
    try {
      return await loadSession(api);
    } catch (e) {
      const refused = e instanceof ApiError && (e.status === 401 || e.status === 403);
      if (!refused || tokenStore.get() === null) throw e;
      tokenStore.clear();
      return loadSession(api);
    }
  }, [api]);
  const query = useQuery({ queryKey: SESSION_KEY, queryFn: load, staleTime: 60_000 });

  const refresh = useCallback(async () => {
    client.removeQueries({ predicate: (q) => q.queryKey[0] !== SESSION_KEY[0] });
    await client.invalidateQueries({ queryKey: SESSION_KEY });
  }, [client]);

  const useToken = useCallback(
    async (token: string) => {
      tokenStore.set(token);
      try {
        // Rejects when the server does not know the token.
        await client.fetchQuery({ queryKey: SESSION_KEY, queryFn: () => loadSession(api), staleTime: 0 });
      } catch (e) {
        tokenStore.clear();
        // The failed attempt left the session query in error; load who is really signed in.
        await client.invalidateQueries({ queryKey: SESSION_KEY });
        throw e;
      }
      client.removeQueries({ predicate: (q) => q.queryKey[0] !== SESSION_KEY[0] });
    },
    [api, client],
  );

  const signOut = useCallback(async () => {
    if (tokenStore.get() !== null) tokenStore.clear();
    else await api.logout();
    client.setQueryData(SESSION_KEY, SIGNED_OUT);
    client.removeQueries({ predicate: (q) => q.queryKey[0] !== SESSION_KEY[0] });
  }, [api, client]);

  const value = useMemo<SessionState>(
    () => ({ session: query.data ?? SIGNED_OUT, loading: query.isPending, error: query.error, refresh, useToken, signOut }),
    [query.data, query.isPending, query.error, refresh, useToken, signOut],
  );
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

/** Inside a `QueryClientProvider`. `api` is injectable for tests. */
export function AppProviders({ api, children }: { api?: Api; children: ReactNode }) {
  const client = useMemo(() => api ?? new Api({ token: () => tokenStore.get() }), [api]);
  return (
    <ApiContext.Provider value={client}>
      <SessionProvider>{children}</SessionProvider>
    </ApiContext.Provider>
  );
}
