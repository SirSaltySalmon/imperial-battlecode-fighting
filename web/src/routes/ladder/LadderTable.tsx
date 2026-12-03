// The standings: one row per team, cut into tiers by a labelled rule. The tier is the band's heading rather than
// a column, so the table is not painted in tier colours and a rating can be read against its neighbours.

import type { LadderRow } from "@/lib/api";
import { cn } from "@/lib/cn";
import { TD, TH, TR, Table, TeamLink } from "@/ui";
import { bandRows, recordDashes } from "./logic";

const COLUMNS = 5;

export function LadderTable({ rows, mine, rowId }: { rows: readonly LadderRow[]; mine: string | null; rowId: (teamId: string) => string }) {
  const bands = bandRows(rows);
  return (
    <Table label="Standings">
      <thead>
        <tr>
          <TH align="right" className="w-12">
            Rank
          </TH>
          <TH>Team</TH>
          <TH align="right">Rating</TH>
          <TH align="right" title="Games won, lost and drawn">
            Record
          </TH>
          <TH align="right" className="hidden sm:table-cell">
            Games
          </TH>
        </tr>
      </thead>
      {bands.map((band, i) => (
        <tbody key={`${band.tier ?? "none"}-${band.rows[0]!.team_id}`}>
          {band.tier !== null && (
            <tr>
              <th
                colSpan={COLUMNS}
                scope="colgroup"
                className={cn("h-7 border-b border-line bg-canvas px-4 text-left text-xs font-medium text-ink-2", i > 0 && "border-t")}
              >
                {band.tier}
              </th>
            </tr>
          )}
          {band.rows.map((r) => (
            <Standing key={r.team_id} row={r} own={r.team_id === mine} id={rowId(r.team_id)} />
          ))}
        </tbody>
      ))}
    </Table>
  );
}

function Standing({ row, own, id }: { row: LadderRow; own: boolean; id: string }) {
  return (
    <TR id={id} current={own} interactive className="scroll-mt-14">
      <TD align="right" className="text-ink-3">
        {row.rank}
      </TD>
      {/* Takes the free width and truncates a long name; the numbers keep their columns. */}
      <TD className="w-full max-w-0">
        <span title={row.team_name} className="flex min-w-0">
          <TeamLink id={row.team_id} name={row.team_name} own={own} />
        </span>
      </TD>
      <TD align="right">
        {row.provisional && <span className="mr-2 text-xs text-ink-3">provisional</span>}
        <span className={cn("font-medium", row.provisional && "text-ink-2")}>{Math.round(row.rating)}</span>
      </TD>
      <TD align="right" className="text-ink-2">
        {recordDashes(row)}
      </TD>
      <TD align="right" className="hidden text-ink-2 sm:table-cell">
        {row.games}
      </TD>
    </TR>
  );
}
