import qrcode from "qrcode-generator";
import { ShieldCheck } from "lucide-react";
import styles from "./PrintDocumentShell.module.css";
import type { VerificationMeta } from "./types";

export interface VerificationBlockProps {
  verification?: VerificationMeta | null;
  compact?: boolean;
  className?: string;
}

function buildQrSvgPath(data: string): { size: number; path: string } | null {
  try {
    const qr = qrcode(0, "M");
    qr.addData(data);
    qr.make();
    const count = qr.getModuleCount();
    const parts: string[] = [];
    for (let r = 0; r < count; r += 1) {
      for (let c = 0; c < count; c += 1) {
        if (qr.isDark(r, c)) {
          parts.push(`M${c} ${r}h1v1h-1z`);
        }
      }
    }
    return { size: count, path: parts.join("") };
  } catch {
    return null;
  }
}

/**
 * Renders an official verification reference block and QR code ONLY when supplied by props.
 * Uses pure JSX `<svg><path /></svg>` via `qrcode-generator` with zero inline styles.
 */
export function VerificationBlock({
  verification,
  compact = false,
  className = "",
}: VerificationBlockProps) {
  const code = verification?.verificationCode?.trim() || null;
  const url = verification?.verificationUrl?.trim() || null;

  if (!code && !url) return null;

  const qrData = url ?? code;
  const qr = qrData ? buildQrSvgPath(qrData) : null;

  return (
    <aside
      aria-label="Document verification details"
      className={`${styles.avoidBreak} flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#CBD5E1] bg-[#EAF4FC]/45 ${
        compact ? "p-3" : "p-3.5"
      } ${className}`}
    >
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-[#14283F]">
          <ShieldCheck className="h-4 w-4 shrink-0 text-[#1648C7]" aria-hidden="true" />
          <span>Document Verification</span>
        </div>

        {code ? (
          <p className="text-xs text-[#111827]">
            Verification Code:{" "}
            <span className="font-mono font-semibold text-[#1648C7]">{code}</span>
          </p>
        ) : null}

        {url ? (
          <p className="break-all text-[11px] text-[#64748B]">Verify online: {url}</p>
        ) : null}

        {verification?.caption?.trim() ? (
          <p className="text-[11px] text-[#64748B]">{verification.caption.trim()}</p>
        ) : null}
      </div>

      {qr ? (
        <div className="shrink-0 rounded-lg border border-[#CBD5E1] bg-white p-1.5">
          <svg
            viewBox={`0 0 ${qr.size} ${qr.size}`}
            className={compact ? "h-14 w-14" : "h-16 w-16"}
            role="img"
            aria-label="Verification QR code"
            shapeRendering="crispEdges"
          >
            <path d={qr.path} fill="#14283F" />
          </svg>
        </div>
      ) : null}
    </aside>
  );
}
