// Who is in: the seeded entrants with the version each plays, and the teams the lock left out.

import type { Tournament } from "@/lib/api";
import { shortId } from "@/lib/format";
import { CopyButton, Panel, TD, TH, TR, Table, Tag, TeamLink } from "@/ui";
import { fieldText } from "./logic";

export function Entrants({ t }: { t: Tournament }) {
  if (t.status === "draft") {
    return (
      <Panel title="Entrants">
        <p className="text-base text-ink-2">
          Fixed when you lock. The field is {fieldText(t.field).toLowerCase()}; teams without a valid live version then are
          left out, with the reason.
        </p>
      </Panel>
    );
  }
  return (
    <Panel title="Entrants" description={`${t.entrants.length} seeded from the ladder when the field was locked.`} flush>
      <Table label="Entrants">
        <thead>
          <tr>
            <TH align="right" className="w-12">
              Seed
            </TH>
            <TH>Team</TH>
            <TH align="right">Rating</TH>
            <TH className="hidden sm:table-cell">Version</TH>
          </tr>
        </thead>
        <tbody>
          {t.entrants.map((e) => (
            <TR key={e.team_id}>
              <TD align="right" className="text-ink-2">
                {e.seed}
              </TD>
              <TD className="max-w-64">
                <TeamLink id={e.team_id} name={e.name} />
              </TD>
              <TD align="right">
                <span className="inline-flex items-center gap-2">
                  {e.provisional && <Tag>Provisional</Tag>}
                  {e.rating === null ? <span className="text-ink-3">—</span> : Math.round(e.rating)}
                </span>
              </TD>
              <TD className="hidden sm:table-cell">
                {e.submission_id ? (
                  <span className="inline-flex items-center gap-1">
                    <code className="text-ink-2" title={e.submission_id}>
                      {shortId(e.submission_id)}
                    </code>
                    <CopyButton value={e.submission_id} label="Copy version id" />
                  </span>
                ) : (
                  <span className="text-ink-3">—</span>
                )}
              </TD>
            </TR>
          ))}
        </tbody>
      </Table>
      {t.excluded.length > 0 && (
        <div className="border-t border-line">
          <h3 className="px-4 pt-3 pb-1 text-sm font-medium text-ink">Left out</h3>
          <ul>
            {t.excluded.map((x) => (
              <li key={x.team_id} className="flex flex-wrap items-baseline gap-x-3 px-4 py-1.5 text-sm last:pb-3">
                <TeamLink id={x.team_id} name={x.name} className="font-medium" />
                <span className="text-ink-2">{x.reason}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Panel>
  );
}
