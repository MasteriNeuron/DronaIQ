import type { ReactNode } from "react";
import { MessageSquare, RefreshCw } from "lucide-react";

export interface CommsEmptyStateProps {
  title: string;
  message: string;
  icon?: ReactNode;
  onRetry?: () => void;
}

export function CommsEmptyState({
  title,
  message,
  icon,
  onRetry,
}: CommsEmptyStateProps) {
  return (
    <div className="rounded-3xl border border-[#E1EAE6] bg-white p-7 text-center shadow-xs">
      <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-2xl bg-[#E2F8EF] text-[#0F746C]">
        {icon ?? <MessageSquare className="h-5 w-5" aria-hidden="true" />}
      </div>
      <h3 className="mt-3 text-sm font-bold text-[#202B45]">{title}</h3>
      <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-[#64748B]">
        {message}
      </p>
      {onRetry ? (
        <button
          type="button"
          onClick={onRetry}
          className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-[#0F746C] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#183A37]"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Retry</span>
        </button>
      ) : null}
    </div>
  );
}
