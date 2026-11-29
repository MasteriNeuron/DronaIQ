import type { ReactNode } from "react";

export interface PortalEmptyStateProps {
  icon?: ReactNode;
  title?: string;
  message: string;
  action?: ReactNode;
  className?: string;
}

export function PortalEmptyState({
  icon,
  title,
  message,
  action,
  className = "",
}: PortalEmptyStateProps) {
  return (
    <div
      className={`flex flex-col items-center justify-center rounded-lg border border-dashed border-[#E2E8F0] bg-[#F5F7F8]/70 px-4 py-8 text-center ${className}`}
    >
      {icon ? (
        <div className="mb-2.5 flex h-10 w-10 items-center justify-center rounded-full bg-white text-[#64748B] shadow-xs">
          {icon}
        </div>
      ) : null}
      {title ? (
        <p className="text-sm font-semibold text-[#14283F]">{title}</p>
      ) : null}
      <p className="mt-1 max-w-sm text-sm text-[#64748B]">{message}</p>
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}
