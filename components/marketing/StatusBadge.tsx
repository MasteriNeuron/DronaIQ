import { CheckCircle2, Clock, Hammer, Plug } from "lucide-react";
import { STATUS_LABEL, type Status } from "@/lib/marketing/catalog";

const TONE: Record<Status, string> = {
  available: "border-emerald-300/60 bg-dq-green-soft text-dq-green",
  addon: "border-dq-saffron/50 bg-dq-saffron/15 text-dq-navy",
  in_development: "border-blue-300/60 bg-blue-50 text-blue-800",
  planned: "border-dq-navy/15 bg-dq-navy/[0.05] text-dq-navy/65",
};
const ICON = { available: CheckCircle2, addon: Plug, in_development: Hammer, planned: Clock } as const;

/** Availability pill. Every module and integration must show one so nothing unreleased reads as shipped. */
export function StatusBadge({ status, className = "" }: { status: Status; className?: string }) {
  const I = ICON[status];
  return (
    <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-[10px] font-semibold ${TONE[status]} ${className}`}>
      <I className="h-3 w-3" aria-hidden />{STATUS_LABEL[status]}
    </span>
  );
}
