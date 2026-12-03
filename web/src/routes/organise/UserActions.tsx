// Banning one account: by id or email. The server keeps no list of banned accounts to show, so the result of
// each action stays on the page with its undo.

import { useState, type FormEvent } from "react";
import { Button, Confirm, ErrorNotice, Field, Input, Mono, Notice } from "@/ui";
import { useUserAction, type UserAction } from "./data";
import type { UserBanResult } from "./types";

const WHAT = {
  ban: "Signs the account out everywhere and stops its sign-in and tokens. Its team keeps playing; suspend the team to stop that.",
  unban: "Lets the account sign in again. Its old sessions and tokens stay revoked.",
} as const;

export function UserActions() {
  const act = useUserAction();
  const [user, setUser] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | undefined>();
  const [confirm, setConfirm] = useState<UserAction["kind"] | null>(null);
  const [done, setDone] = useState<{ result: UserBanResult; undone: boolean } | null>(null);
  const [undoError, setUndoError] = useState<unknown>(null);

  const ask = (kind: UserAction["kind"]) => (e?: FormEvent) => {
    e?.preventDefault();
    if (user.trim() === "") {
      setError("Give the account's id or email.");
      return;
    }
    setError(undefined);
    setConfirm(kind);
  };

  const run = async (kind: UserAction["kind"]) => {
    const result = await act.mutateAsync({ kind, user, reason });
    setUndoError(null);
    setDone({ result, undone: false });
  };

  const undo = async () => {
    if (!done) return;
    setUndoError(null);
    try {
      const result = await act.mutateAsync({ kind: done.result.banned ? "unban" : "ban", user: done.result.user.id, reason: "undo" });
      setDone({ result, undone: true });
    } catch (e) {
      setUndoError(e);
    }
  };

  const who = user.trim();
  return (
    <div className="flex flex-col gap-4">
      {done && (
        <Notice
          tone="ok"
          title={`${done.undone ? "Undone. " : ""}${done.result.banned ? "Banned" : "Unbanned"} ${done.result.user.display_name}`}
          action={
            !done.undone && (
              <Button size="sm" loading={act.isPending} onClick={() => void undo()}>
                Undo
              </Button>
            )
          }
        >
          <Mono>{done.result.user.email}</Mono> · <Mono>{done.result.user.id}</Mono>
        </Notice>
      )}
      {undoError !== null && <ErrorNotice error={undoError} title="The undo did not go through" />}
      <form onSubmit={ask("ban")} className="flex max-w-form flex-col gap-4" noValidate>
        <Field label="Account" hint="Its user id or email." error={error}>
          {(c) => <Input {...c} value={user} spellCheck={false} autoComplete="off" onChange={(e) => setUser(e.target.value)} />}
        </Field>
        <Field label="Reason" optional hint="Kept in the audit log only; the account is not told.">
          {(c) => <Input {...c} value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} />}
        </Field>
        <div className="flex flex-wrap gap-2">
          <Button type="submit">Ban account</Button>
          <Button variant="ghost" onClick={() => ask("unban")()}>
            Unban account
          </Button>
        </div>
      </form>
      <Confirm
        open={confirm === "ban"}
        onOpenChange={(o) => !o && setConfirm(null)}
        title={`Ban ${who}?`}
        description={WHAT.ban}
        confirmLabel="Ban account"
        onConfirm={() => run("ban")}
      />
      <Confirm
        open={confirm === "unban"}
        onOpenChange={(o) => !o && setConfirm(null)}
        title={`Unban ${who}?`}
        description={WHAT.unban}
        confirmLabel="Unban account"
        variant="primary"
        onConfirm={() => run("unban")}
      />
    </div>
  );
}
