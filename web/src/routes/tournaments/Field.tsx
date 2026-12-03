// A tournament before it starts: who entered, in seed order with their ratings, and who was left out and why.

import { Users } from "lucide-react";
import type { Tournament } from "@/lib/api";
import { EmptyState, Panel, TD, TH, TR, Table, Tag, TeamLink } from "@/ui";
import { fieldText } from "./text";

export function Field({ t, ownTeam }: { t: Tournament; ownTeam: string | null }) {
  if (t.entrants.length === 0) {
    return (
      <Panel title="Entrants" className="max-w-prose">
        <EmptyState icon={<Users aria-hidden size={20} strokeWidth={1.5} />} title="The field is not drawn yet">
          It is fixed when an organiser locks the tournament: {fieldText(t.field).toLowerCase()}, seeded by rating.
        </EmptyState>
      </Panel>
    );
  }
  return (
    <div className="flex max-w-prose flex-col gap-6">
      <Panel title="Entrants" description={`${fieldText(t.field)}, seeded by rating when the tournament was locked.`} flush>
        <Table label="Entrants">
          <thead>
            <tr>
              <TH align="right" className="w-16">
                Seed
              </TH>
              <TH>Team</TH>
              <TH align="right">Rating</TH>
            </tr>
          </thead>
          <tbody>
            {t.entrants.map((e) => (
              <TR key={e.team_id} current={e.team_id === ownTeam}>
                <TD align="right" className="nums text-ink-3">
                  {e.seed}
                </TD>
                <TD className="max-w-0 w-full">
                  <TeamLink id={e.team_id} name={e.name} own={e.team_id === ownTeam} />
                </TD>
                <TD align="right" className="nums">
                  <span className="inline-flex items-center gap-2">
                    {e.provisional && <Tag>Provisional</Tag>}
                    {e.rating === null ? <span className="text-ink-3">—</span> : Math.round(e.rating)}
                  </span>
                </TD>
              </TR>
            ))}
          </tbody>
        </Table>
      </Panel>
      {t.excluded.length > 0 && (
        <Panel title="Left out" description="Teams in the field that cannot play this tournament." flush>
          <Table label="Teams left out">
            <thead>
              <tr>
                <TH>Team</TH>
                <TH>Reason</TH>
              </tr>
            </thead>
            <tbody>
              {t.excluded.map((e) => (
                <TR key={e.team_id} current={e.team_id === ownTeam}>
                  <TD>
                    <TeamLink id={e.team_id} name={e.name} own={e.team_id === ownTeam} />
                  </TD>
                  <TD className="whitespace-normal text-ink-2">{e.reason}</TD>
                </TR>
              ))}
            </tbody>
          </Table>
        </Panel>
      )}
    </div>
  );
}
