// How others get in, and how tools act as the team: the join code and the team token. Any member, or the team
// token itself, may rotate the code and make a new token (docs/api/auth.md, "Teams"). The client has no
// methods for these two calls, so they go through `api.request` here.

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import { useState } from "react";
import { SESSION_KEY, useApi, useSession } from "@/lib/app-context";
import type { Session } from "@/lib/session";
import { Button, Confirm, CopyField, Mono, Notice, Panel } from "@/ui";

interface RotateResponse {
  team_id: string;
  join_code: string;
}

interface TokenResponse {
  team_id: string;
  name: string;
  token: string;
}

export function JoinCodePanel({ code, full }: { code: string | null; full: boolean }) {
  const api = useApi();
  const client = useQueryClient();
  const [asking, setAsking] = useState(false);
  const rotate = useMutation({
    mutationFn: () => api.request<RotateResponse>("POST", "teams/join-code/rotate"),
    onSuccess: async ({ join_code }) => {
      // The code lives in the session (`GET me`); put the new one there at once, then ask again.
      client.setQueryData<Session>(SESSION_KEY, (s) => (s?.team ? { ...s, team: { ...s.team, join_code } } : s));
      await client.invalidateQueries({ queryKey: SESSION_KEY });
    },
  });
  return (
    <Panel
      title="Join code"
      actions={
        <Button size="sm" variant="ghost" icon={<RefreshCw aria-hidden size={16} strokeWidth={1.5} />} onClick={() => setAsking(true)}>
          {code ? "Rotate code" : "Make a code"}
        </Button>
      }
    >
      <div className="flex flex-col gap-2">
        {code ? (
          <CopyField value={code} label="Copy join code" />
        ) : (
          <p className="text-base text-ink-2">This session cannot read the current code. Make a new one to see it.</p>
        )}
        <p className="text-sm text-ink-3">
          {full
            ? "The team is full: the code admits nobody until someone leaves."
            : "Whoever has this code can join the team while it has room. Send it to teammates only."}
        </p>
      </div>
      <Confirm
        open={asking}
        onOpenChange={setAsking}
        variant="primary"
        title={code ? "Rotate the join code?" : "Make a join code?"}
        description={
          code
            ? "The current code stops working at once; anyone you sent it to and who has not joined yet needs the new one. Members stay."
            : "If the team already has a code, it stops working at once. Members stay."
        }
        confirmLabel={code ? "Rotate code" : "Make code"}
        onConfirm={() => rotate.mutateAsync()}
      />
    </Panel>
  );
}

/** The new token is held in this component only: it is gone when the person leaves the page. */
export function TokenPanel() {
  const api = useApi();
  const [asking, setAsking] = useState(false);
  const { session, useToken: signInWith } = useSession();
  const [token, setToken] = useState<string | null>(null);
  const regenerate = useMutation({
    mutationFn: () => api.request<TokenResponse>("POST", "team/token"),
    onSuccess: async (r) => {
      setToken(r.token);
      // A tab signed in with the team token has just revoked its own credential: carry on with the new one.
      if (!session.user && session.via === "token") await signInWith(r.token);
    },
  });
  return (
    <Panel
      title="Team token"
      actions={
        <Button size="sm" variant="ghost" onClick={() => setAsking(true)}>
          {token ? "Make another" : "Make a new token"}
        </Button>
      }
    >
      <div className="flex flex-col gap-3">
        <p className="text-base text-ink-2">
          Lets the CLI and CI upload versions as the team, without an account: set it as <Mono>IBC_TOKEN</Mono> or pass
          it to <Mono>ibc login --token</Mono>. It is shown once, when it is made.
        </p>
        {token && (
          <>
            <CopyField value={token} label="Copy team token" />
            <Notice tone="warn" title="Copy it now">
              You will not see this token again once you leave this page. The previous one no longer works.
            </Notice>
          </>
        )}
      </div>
      <Confirm
        open={asking}
        onOpenChange={setAsking}
        title="Make a new team token?"
        description="The current team token stops working at once, in every CLI and CI job that uses it. The new one is shown here, once."
        confirmLabel="Make new token"
        onConfirm={() => regenerate.mutateAsync()}
      />
    </Panel>
  );
}
