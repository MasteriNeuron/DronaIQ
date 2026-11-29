import type { ReactNode } from "react";
import styles from "./PrintDocumentShell.module.css";

export interface PrintTableColumn<T> {
  key: string;
  header: string;
  align?: "left" | "right" | "center";
  widthClass?: string;
  render: (row: T, index: number) => ReactNode;
}

export interface PrintTableProps<T> {
  columns: readonly PrintTableColumn<T>[];
  rows: readonly T[];
  rowKey: (row: T, index: number) => string;
  caption?: string;
  emptyMessage?: string;
  footerRow?: ReactNode;
  compact?: boolean;
  className?: string;
}

const ALIGN_CLS: Record<"left" | "right" | "center", string> = {
  left: "text-left",
  right: "text-right",
  center: "text-center",
};

/**
 * Multi-page safe A4 print table. Repeats table headers across page breaks (`table-header-group`)
 * and keeps individual rows intact without locking the entire table to one page.
 */
export function PrintTable<T>({
  columns,
  rows,
  rowKey,
  caption,
  emptyMessage = "No line items available.",
  footerRow,
  compact = false,
  className = "",
}: PrintTableProps<T>) {
  const cellPad = compact ? "px-2.5 py-1.5" : "px-3 py-2";

  return (
    <div className={`${styles.tableWrap} rounded-xl border border-[#CBD5E1] bg-white ${className}`}>
      <table className={`${styles.printTable} text-xs text-[#111827]`}>
        {caption ? <caption className="sr-only">{caption}</caption> : null}
        <thead>
          <tr className="border-b border-[#CBD5E1] bg-[#EAF4FC]">
            {columns.map((col) => (
              <th
                key={col.key}
                scope="col"
                className={`${cellPad} font-semibold tracking-wide text-[#14283F] ${
                  ALIGN_CLS[col.align ?? "left"]
                } ${col.widthClass ?? ""}`}
              >
                {col.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-[#CBD5E1]">
          {rows.length === 0 ? (
            <tr>
              <td
                colSpan={columns.length}
                className="px-3 py-4 text-center text-xs text-[#64748B]"
              >
                {emptyMessage}
              </td>
            </tr>
          ) : (
            rows.map((row, idx) => (
              <tr key={rowKey(row, idx)} className={idx % 2 === 1 ? "bg-[#F1F5F9]/35" : "bg-white"}>
                {columns.map((col) => (
                  <td
                    key={col.key}
                    className={`${cellPad} align-top tabular-nums ${ALIGN_CLS[col.align ?? "left"]}`}
                  >
                    {col.render(row, idx)}
                  </td>
                ))}
              </tr>
            ))
          )}
        </tbody>
        {footerRow ? (
          <tfoot className="border-t-2 border-[#CBD5E1] bg-[#EAF4FC]/50 font-semibold">
            {footerRow}
          </tfoot>
        ) : null}
      </table>
    </div>
  );
}
