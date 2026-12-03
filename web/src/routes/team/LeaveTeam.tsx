// Leaving: apart from everything else on the page, behind a confirmation that says what happens.

import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import type { Member } from "@/lib/api";
import { useApi, useSession } from "@/lib/app-context";
import { Button, Confirm } from "@/ui";
import { leaveConsequences } from "./logic";

export function LeaveTeam({ team, members, me }: { team: string; members: Member[]; me: string }) {
  const api = useApi();
  const { refresh } = useSession();
  const [asking, setAsking] = useState(false);
  const leave = useMutation({
    mutationFn: () => api.leaveTeam(),
    onSuccess: () => refresh(),
  });
  const consequences = leaveConsequences(team, members, me);
  return (
    <section aria-labelledby="leave-team" className="flex flex-wrap items-center gap-x-6 gap-y-3 border-t border-line pt-6">
      <div className="min-w-0 flex-1 basis-72">
        <h2 id="leave-team" className="text-base font-semibold text-ink">
          Leave team
        </h2>
        <p className="mt-0.5 text-base text-ink-3">You stop being a member. The team, its versions and its rating stay.</p>
      </div>
      <Button onClick={() => setAsking(true)}>Leave team</Button>
      <Confirm
        open={asking}
        onOpenChange={setAsking}
        title={`Leave ${team}?`}
        description={
          <span className="flex flex-col gap-2">
            {consequences.map((line) => (
              <span key={line}>{line}</span>
            ))}
          </span>
        }
        confirmLabel="Leave team"
        onConfirm={() => leave.mutateAsync()}
      />
    </section>
  );
}
