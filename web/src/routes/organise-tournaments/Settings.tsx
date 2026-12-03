// The tournament's settings, and the one that can still change before the start: live rounds.

import { useState } from "react";
import type { Tournament } from "@/lib/api";
import { useApi } from "@/lib/app-context";
import { Button, Fact, Facts, Notice, Panel, Time } from "@/ui";
import { LiveRoundsPicker } from "./LiveRoundsPicker";
import { fieldText, liveRoundsLabel, liveRoundsMeaning, rankedPaused, refusalText } from "./logic";
import { useTournamentWrite } from "./queries";

export function Settings({ t }: { t: Tournament }) {
  const editable = t.status === "draft" || t.status === "locked";
  const [open, setEditing] = useState(false);
  // A tournament started elsewhere closes the editor: its live rounds are fixed now.
  const editing = open && editable;
  return (
    <Panel
      title="Settings"
      actions={
        editable &&
        !editing && (
          <Button size="sm" variant="ghost" onClick={() => setEditing(true)}>
            Change live rounds
          </Button>
        )
      }
    >
      <Facts>
        <Fact label="Format">{t.format === "single" ? "Single elimination" : "Double elimination"}</Fact>
        <Fact label="Games per pairing">{t.games}</Fact>
        <Fact label="Field">{fieldText(t.field)}</Fact>
        <Fact label="Live rounds">
          {editing ? (
            <LiveRoundsEditor t={t} onDone={() => setEditing(false)} />
          ) : (
            <span className="flex flex-col">
              <span>{liveRoundsLabel(t.format, t.live_rounds)}</span>
              <span className="text-sm text-ink-3">{liveRoundsMeaning(t.format, t.live_rounds, t.entrants.length || undefined)}</span>
            </span>
          )}
        </Fact>
        <Fact label="Created">
          <Time iso={t.created_at} exact />
        </Fact>
        {t.locked_at && (
          <Fact label="Locked">
            <Time iso={t.locked_at} exact />
          </Fact>
        )}
        {t.started_at && (
          <Fact label="Started">
            <Time iso={t.started_at} exact />
          </Fact>
        )}
        {t.finished_at && (
          <Fact label="Finished">
            <Time iso={t.finished_at} exact />
          </Fact>
        )}
        {t.status !== "draft" && rankedPaused(t.ranked_paused_until) && (
          <Fact label="Ranked play">
            Paused until <Time iso={t.ranked_paused_until} exact />
          </Fact>
        )}
      </Facts>
    </Panel>
  );
}

function LiveRoundsEditor({ t, onDone }: { t: Tournament; onDone: () => void }) {
  const api = useApi();
  const [value, setValue] = useState<number | null>(t.live_rounds);
  const save = useTournamentWrite(t.id, (n: number) => api.setLiveRounds(t.id, n));
  return (
    <form
      className="flex max-w-form flex-col gap-3 py-1"
      onSubmit={(e) => {
        e.preventDefault();
        if (value !== null) save.mutate(value, { onSuccess: onDone });
      }}
    >
      <LiveRoundsPicker format={t.format} value={value ?? -1} onChange={setValue} teams={t.entrants.length || undefined} />
      {save.error && (
        <Notice tone="bad" title="Live rounds were not changed">
          {refusalText(save.error)}
        </Notice>
      )}
      <div className="flex gap-2">
        <Button type="submit" size="sm" loading={save.isPending} disabled={value === null}>
          Save live rounds
        </Button>
        <Button size="sm" variant="ghost" onClick={onDone} disabled={save.isPending}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
