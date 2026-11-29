import type { ReactNode } from "react";
import { Bus, RefreshCw } from "lucide-react";

export interface TransportEmptyStateProps {
  title: string;
  message: string;
  icon?: ReactNode;
  onRetry?: () => void;
}

export function TransportEmptyState({
  title,
  message,
  icon,
  onRetry,
}: TransportEmptyStateProps) {
  return (
    <div className="rounded-3xl border border-[#E4E8F1] bg-white p-8 text-center shadow-xs">
      <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#E5F6F7] text-[#087F8C]">
        {icon ?? <Bus className="h-5 w-5" aria-hidden="true" />}
      </div>
      <h2 className="mt-3.5 text-base font-bold text-[#17243D]">{title}</h2>
      <p className="mx-auto mt-1.5 max-w-md text-sm leading-relaxed text-[#64748B]">
        {message}
      </p>
      {onRetry ? (
        <button
          type="button"
          onClick={onRetry}
          className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-[#087F8C] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#103B46]"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Retry</span>
        </button>
      ) : null}
    </div>
  );
}
