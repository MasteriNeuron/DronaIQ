import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { StatusBadge, type StatusBadgeVariant } from "./StatusBadge";

export interface ActionQueueItemProps {
  title: string;
  description?: string | null;
  referenceId?: string | null;
  createdAt?: string | null;
  statusLabel: string;
  statusVariant: StatusBadgeVariant;
  priorityLabel?: string | null;
  priorityVariant?: StatusBadgeVariant;
  href?: string | null;
}

export function ActionQueueItem({
  title,
  description,
  referenceId,
  createdAt,
  statusLabel,
  statusVariant,
  priorityLabel,
  priorityVariant = "neutral",
  href,
}: ActionQueueItemProps) {
  return (
    <div className="flex flex-col justify-between gap-3 rounded-lg border border-[#E2E8F0] bg-white p-3.5 transition hover:border-slate-300 sm:flex-row sm:items-center">
      <div className="min-w-0 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="font-sans text-sm font-semibold text-[#14283F]">{title}</h3>
          <StatusBadge variant={statusVariant}>{statusLabel}</StatusBadge>
          {priorityLabel ? (
            <StatusBadge variant={priorityVariant} showDot={false}>
              {priorityLabel}
            </StatusBadge>
          ) : null}
        </div>
        {description ? (
          <p className="text-xs leading-relaxed text-[#64748B]">{description}</p>
        ) : null}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#64748B]">
          {referenceId ? <span className="font-mono">{referenceId}</span> : null}
          {createdAt ? <span>{createdAt}</span> : null}
        </div>
      </div>

      {href ? (
        <Link
          href={href}
          className="inline-flex shrink-0 items-center gap-1 self-start rounded-lg border border-[#E2E8F0] bg-[#F5F7F8] px-3 py-1.5 text-xs font-medium text-[#14283F] transition hover:border-[#167C80] hover:bg-white hover:text-[#167C80] sm:self-center"
        >
          <span>Review</span>
          <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Link>
      ) : null}
    </div>
  );
}
