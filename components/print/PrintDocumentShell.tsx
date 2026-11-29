"use client";

import type { ReactNode } from "react";
import { Printer } from "lucide-react";
import styles from "./PrintDocumentShell.module.css";

export interface PrintDocumentShellProps {
  /** Short label displayed in the screen-only preview toolbar. */
  documentLabel?: string;
  /** Optional concise note shown beside the Print / Save as PDF button. */
  helperText?: string;
  /** Optional extra controls rendered in the screen-only toolbar. */
  toolbarActions?: ReactNode;
  children: ReactNode;
  className?: string;
}

/**
 * Shared A4 document preview and print shell.
 * Centers an A4 (`210mm`) white paper sheet on screen and strips preview chrome during print.
 */
export function PrintDocumentShell({
  documentLabel,
  helperText = "Use Print / Save as PDF in your browser with A4 paper size selected.",
  toolbarActions,
  children,
  className = "",
}: PrintDocumentShellProps) {
  const handlePrint = () => {
    if (typeof window !== "undefined" && typeof window.print === "function") {
      window.print();
    }
  };

  return (
    <div className={`${styles.canvas} ${className}`}>
      <div
        className={`${styles.toolbar} flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#CBD5E1] bg-white px-4 py-3 shadow-xs`}
      >
        <div className="min-w-0">
          {documentLabel ? (
            <p className="font-sans text-sm font-semibold text-[#14283F]">
              {documentLabel}
            </p>
          ) : null}
          {helperText ? (
            <p className="text-xs text-[#64748B]">{helperText}</p>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {toolbarActions}
          <button
            type="button"
            onClick={handlePrint}
            className="inline-flex items-center gap-2 rounded-lg bg-[#1648C7] px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-[#2563D9] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1648C7]"
          >
            <Printer className="h-4 w-4" aria-hidden="true" />
            <span>Print / Save as PDF</span>
          </button>
        </div>
      </div>

      <article className={styles.sheet}>{children}</article>
    </div>
  );
}
