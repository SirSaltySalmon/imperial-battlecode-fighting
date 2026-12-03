import type { HTMLAttributes, ReactNode, TdHTMLAttributes, ThHTMLAttributes } from "react";
import { cn } from "@/lib/cn";

/**
 * A data table: 13px, tabular numerals, hairlines between rows, no zebra stripes. It scrolls sideways inside
 * its own box on a narrow screen, so the page never does. Numbers are right-aligned (`align="right"`). A
 * column head with no visible text takes an `aria-label`, not hidden text.
 *
 *   <Table label="Standings">
 *     <thead><tr><TH>Team</TH><TH align="right">Rating</TH></tr></thead>
 *     <tbody><TR><TD>…</TD><TD align="right">1500</TD></TR></tbody>
 *   </Table>
 */
export function Table({ label, className, children }: { label: string; className?: string; children: ReactNode }) {
  return (
    <div className={cn("relative overflow-x-auto", className)}>
      <table aria-label={label} className="w-full border-collapse text-left text-sm">
        {children}
      </table>
    </div>
  );
}

type Align = "left" | "right" | "center";
const aligns: Record<Align, string> = { left: "text-left", right: "text-right", center: "text-center" };

export function TH({ align = "left", className, children, ...rest }: Omit<ThHTMLAttributes<HTMLTableCellElement>, "align"> & { align?: Align }) {
  return (
    <th scope="col" className={cn("h-8 border-b border-line px-3 text-xs font-medium whitespace-nowrap text-ink-3 first:pl-4 last:pr-4", aligns[align], className)} {...rest}>
      {children}
    </th>
  );
}

/** `current`: the signed-in team's own row. `interactive`: the row highlights under the pointer (it holds a link). */
export function TR({
  current = false,
  interactive = false,
  className,
  children,
  ...rest
}: HTMLAttributes<HTMLTableRowElement> & { current?: boolean; interactive?: boolean }) {
  return (
    <tr
      aria-current={current ? "true" : undefined}
      className={cn(
        "border-b border-line last:border-b-0",
        interactive && "transition-colors duration-120 ease-out hover:bg-wash",
        current && "bg-accent-soft",
        className,
      )}
      {...rest}
    >
      {children}
    </tr>
  );
}

export function TD({ align = "left", className, children, ...rest }: Omit<TdHTMLAttributes<HTMLTableCellElement>, "align"> & { align?: Align }) {
  return (
    <td className={cn("h-9 px-3 whitespace-nowrap text-ink first:pl-4 last:pr-4", aligns[align], className)} {...rest}>
      {children}
    </td>
  );
}
