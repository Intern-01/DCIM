import { mdiDeleteOutline, mdiPlus } from "@mdi/js";
import type { ReactNode } from "react";

import { Button, ToolButton } from "@/shared/ui/Button";

export interface RowsColumn<T> {
  key: keyof T & string;
  header: string;
  /** Column width in px; one column without a width takes the rest. */
  width?: number;
  type?: "text" | "number" | "select";
  /** Values of a select; "" is shown as a blank choice when `optional`. */
  options?: ReadonlyArray<{ value: string; label: string }>;
  optional?: boolean;
  /** id of a <datalist> with suggestions for a text column. */
  list?: string;
}

interface RowsEditorProps<T> {
  columns: ReadonlyArray<RowsColumn<T>>;
  /** Every value is kept as text while editing. */
  rows: ReadonlyArray<T>;
  onChange: (rows: T[]) => void;
  /** A blank row for the Add button. */
  newRow: () => T;
  /** Messages by "rowIndex.key" from the server. */
  errors?: Record<string, string | undefined>;
  addLabel?: string;
  emptyLabel?: string;
  footer?: ReactNode;
}

/** Table whose cells are inputs: add, edit and remove rows, then save the whole list. */
export function RowsEditor<T extends Record<string, string>>({ columns, rows, onChange, newRow, errors, addLabel = "Add row", emptyLabel = "No rows", footer }: RowsEditorProps<T>) {
  const setCell = (index: number, key: string, value: string) => onChange(rows.map((r, i) => (i === index ? { ...r, [key]: value } : r)));

  return (
    <>
      <div className="overflow-x-auto">
        <table className="table table-edit">
          <thead>
            <tr>
              <th style={{ width: 34 }} className="num">
                #
              </th>
              {columns.map((c) => (
                <th key={c.key} style={c.width ? { width: c.width } : undefined}>
                  {c.header}
                </th>
              ))}
              <th style={{ width: 40 }} />
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => (
              // Rows have no stable id while editing; the index is the identity of a position in the list.
              // eslint-disable-next-line react/no-array-index-key
              <tr key={index}>
                <td className="num text-muted">{index + 1}</td>
                {columns.map((c) => {
                  const error = errors?.[`${index}.${c.key}`];
                  const label = `${c.header}, row ${index + 1}`;
                  return (
                    <td key={c.key}>
                      {c.type === "select" ? (
                        <select className={`form-control ${error ? "has-error" : ""}`} aria-label={label} aria-invalid={error ? true : undefined} title={error} value={row[c.key]} onChange={(e) => setCell(index, c.key, e.target.value)}>
                          {c.optional ? <option value="" /> : null}
                          {(c.options ?? []).map((o) => (
                            <option key={o.value} value={o.value}>
                              {o.label}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <input
                          className={`form-control ${c.type === "number" ? "num" : ""} ${error ? "has-error" : ""}`}
                          type={c.type === "number" ? "number" : "text"}
                          step={c.type === "number" ? "any" : undefined}
                          list={c.list}
                          aria-label={label}
                          aria-invalid={error ? true : undefined}
                          title={error}
                          value={row[c.key]}
                          onChange={(e) => setCell(index, c.key, e.target.value)}
                        />
                      )}
                    </td>
                  );
                })}
                <td className="actions">
                  <ToolButton icon={mdiDeleteOutline} label={`Remove row ${index + 1}`} onClick={() => onChange(rows.filter((_, i) => i !== index))} />
                </td>
              </tr>
            ))}
            {rows.length === 0 ? (
              <tr>
                <td colSpan={columns.length + 2} className="table-empty">
                  {emptyLabel}
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-center gap-2 border-t border-[var(--color-line-soft)] px-[10px] py-2">
        <Button size="sm" icon={mdiPlus} onClick={() => onChange([...rows, newRow()])}>
          {addLabel}
        </Button>
        {footer}
      </div>
    </>
  );
}
