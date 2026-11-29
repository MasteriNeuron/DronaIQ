import styles from "./PrintDocumentShell.module.css";
import type { DocumentSignature } from "./types";

export interface SignatureBlockProps {
  signatures: readonly DocumentSignature[];
  compact?: boolean;
  className?: string;
}

const GRID_BY_COUNT: Record<number, string> = {
  1: "grid-cols-1",
  2: "grid-cols-2",
  3: "grid-cols-3",
};

/**
 * Print-safe signature row kept together via `break-inside: avoid`.
 */
export function SignatureBlock({
  signatures,
  compact = false,
  className = "",
}: SignatureBlockProps) {
  if (signatures.length === 0) return null;
  const colsClass = GRID_BY_COUNT[signatures.length] ?? "grid-cols-1 sm:grid-cols-3";

  return (
    <section
      aria-label="Authorised signatures"
      className={`${styles.avoidBreak} grid gap-6 ${compact ? "pt-5" : "pt-8"} ${colsClass} ${className}`}
    >
      {signatures.map((sig) => (
        <div key={sig.roleLabel} className="flex flex-col items-center text-center">
          <div className="w-full max-w-[180px] border-t border-[#14283F]/60 pt-2">
            <p className="font-sans text-xs font-semibold text-[#14283F]">
              {sig.roleLabel}
            </p>
            {sig.signerName?.trim() ? (
              <p className="mt-0.5 text-[11px] text-[#64748B]">{sig.signerName.trim()}</p>
            ) : null}
            {sig.note?.trim() ? (
              <p className="mt-0.5 text-[10px] text-[#64748B]">{sig.note.trim()}</p>
            ) : null}
          </div>
        </div>
      ))}
    </section>
  );
}
