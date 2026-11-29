import { AlertTriangle, RefreshCw } from "lucide-react";

export interface PortalErrorStateProps {
  title?: string;
  message: string;
  onRetry?: () => void;
  retrying?: boolean;
  compact?: boolean;
}

export function PortalErrorState({
  title = "Unable to load live institutional data",
  message,
  onRetry,
  retrying = false,
  compact = false,
}: PortalErrorStateProps) {
  if (compact) {
    return (
      <div
        role="alert"
        className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-[#92600A]"
      >
        <div className="flex items-center gap-2.5">
          <AlertTriangle className="h-4 w-4 shrink-0 text-[#D89A36]" aria-hidden="true" />
          <span>{message}</span>
        </div>
        {onRetry ? (
          <button
            type="button"
            onClick={onRetry}
            disabled={retrying}
            className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-white px-3 py-1 text-xs font-semibold text-[#14283F] transition hover:bg-amber-100 disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${retrying ? "animate-spin" : ""}`} aria-hidden="true" />
            <span>{retrying ? "Retrying..." : "Retry"}</span>
          </button>
        ) : null}
      </div>
    );
  }

  return (
    <div
      role="alert"
      className="mx-auto mt-10 max-w-lg rounded-2xl border border-[#E2E8F0] bg-white p-8 text-center shadow-xs"
    >
      <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-red-50 text-[#DC2626]">
        <AlertTriangle className="h-6 w-6" aria-hidden="true" />
      </div>
      <h2 className="mt-4 font-sans text-lg font-semibold text-[#14283F]">{title}</h2>
      <p className="mt-2 text-sm leading-relaxed text-[#64748B]">{message}</p>
      {onRetry ? (
        <button
          type="button"
          onClick={onRetry}
          disabled={retrying}
          className="mt-6 inline-flex items-center gap-2 rounded-lg bg-[#167C80] px-4 py-2.5 text-sm font-medium text-white transition hover:bg-[#126669] disabled:opacity-60"
        >
          <RefreshCw className={`h-4 w-4 ${retrying ? "animate-spin" : ""}`} aria-hidden="true" />
          <span>{retrying ? "Retrying..." : "Retry now"}</span>
        </button>
      ) : null}
    </div>
  );
}
