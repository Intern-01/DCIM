import clsx from "clsx";
import type { ReactNode } from "react";

interface InfoTableProps {
  /** Name for screen readers. */
  label?: string;
  /** false = no Property / Value line on top: for a line or two, or beside gauges. */
  head?: boolean;
  className?: string;
  /** `InfoRow`s. */
  children: ReactNode;
}

/** Facts about one thing: a name and its value on every line. */
export function InfoTable({ label, head = true, className, children }: InfoTableProps) {
  return (
    <table className={clsx("table info", !head && "info-bare", className)} aria-label={label}>
      {head ? (
        <thead>
          <tr>
            <th>Property</th>
            <th>Value</th>
          </tr>
        </thead>
      ) : null}
      <tbody>{children}</tbody>
    </table>
  );
}

export function InfoRow({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <tr>
      <th scope="row">{label}</th>
      <td>{children}</td>
    </tr>
  );
}
