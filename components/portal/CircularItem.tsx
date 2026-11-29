import { Pin } from "lucide-react";
import { StatusBadge, type StatusBadgeVariant } from "./StatusBadge";

export interface CircularItemProps {
  title: string;
  preview: string;
  publishedDate: string;
  audienceLabel: string;
  categoryLabel?: string;
  priority?: "normal" | "important" | "urgent";
  circularNo?: string | null;
  isPinned?: boolean;
}

const PRIORITY_VARIANT: Record<"normal" | "important" | "urgent", StatusBadgeVariant> = {
  normal: "neutral",
  important: "warning",
  urgent: "danger",
};

export function CircularItem({
  title,
  preview,
  publishedDate,
  audienceLabel,
  categoryLabel,
  priority = "normal",
  circularNo,
  isPinned = false,
}: CircularItemProps) {
  return (
    <article className="border-b border-[#E2E8F0] py-3.5 first:pt-0 last:border-b-0 last:pb-0">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          {isPinned ? (
            <Pin className="h-3.5 w-3.5 shrink-0 text-[#167C80]" aria-label="Pinned notice" />
          ) : null}
          <h3 className="font-sans text-sm font-semibold text-[#14283F]">{title}</h3>
        </div>
        <span className="shrink-0 text-xs text-[#64748B]">{publishedDate}</span>
      </div>

      {preview ? (
        <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-[#64748B]">{preview}</p>
      ) : null}

      <div className="mt-2 flex flex-wrap items-center gap-2">
        <StatusBadge variant="info" showDot={false}>
          {audienceLabel}
        </StatusBadge>
        {categoryLabel ? (
          <StatusBadge variant="neutral" showDot={false}>
            {categoryLabel}
          </StatusBadge>
        ) : null}
        {priority !== "normal" ? (
          <StatusBadge variant={PRIORITY_VARIANT[priority]}>
            {priority === "urgent" ? "Urgent" : "Important"}
          </StatusBadge>
        ) : null}
        {circularNo ? (
          <span className="font-mono text-[11px] text-[#64748B]">{circularNo}</span>
        ) : null}
      </div>
    </article>
  );
}
