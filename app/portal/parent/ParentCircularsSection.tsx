"use client";

import { useState } from "react";
import { CheckCheck, Megaphone } from "lucide-react";
import { PortalEmptyState } from "@/components/portal/PortalEmptyState";
import { SectionCard } from "@/components/portal/SectionCard";
import { StatusBadge, type StatusBadgeVariant } from "@/components/portal/StatusBadge";
import { formatIstDate } from "@/lib/portal/format";
import type { ParentRecentAnnouncement } from "./types";

export interface ParentCircularsSectionProps {
  announcements: readonly ParentRecentAnnouncement[];
  unacknowledgedCount: number;
  onAcknowledge: (announcementId: string) => Promise<void>;
}

const PRIORITY_BADGE: Record<
  ParentRecentAnnouncement["priority"],
  { label: string; variant: StatusBadgeVariant }
> = {
  normal: { label: "Circular", variant: "neutral" },
  important: { label: "Important", variant: "warning" },
  urgent: { label: "Urgent", variant: "danger" },
};

export function ParentCircularsSection({
  announcements,
  unacknowledgedCount,
  onAcknowledge,
}: ParentCircularsSectionProps) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [ackError, setAckError] = useState<string | null>(null);

  const handleAck = async (id: string) => {
    setBusyId(id);
    setAckError(null);
    try {
      await onAcknowledge(id);
    } catch (err) {
      setAckError(
        err instanceof Error ? err.message : "Could not record acknowledgement. Please try again.",
      );
    } finally {
      setBusyId(null);
    }
  };

  return (
    <SectionCard
      id="circulars"
      title="School Circulars & Announcements"
      description="Official notices published for parents and guardians"
      action={
        unacknowledgedCount > 0 ? (
          <StatusBadge variant="warning">
            {unacknowledgedCount} awaiting acknowledgement
          </StatusBadge>
        ) : undefined
      }
      empty={{
        isEmpty: announcements.length === 0,
        content: (
          <PortalEmptyState
            icon={<Megaphone className="h-5 w-5 text-[#2563D9]" />}
            title="No school circulars"
            message="Published announcements and school notices for parents will appear here."
          />
        ),
      }}
      className="rounded-[20px] border-[#E4E8F1]"
    >
      {ackError ? (
        <p role="alert" className="mb-3 rounded-lg bg-red-50 px-3 py-2 text-xs text-[#DC2626]">
          {ackError}
        </p>
      ) : null}

      <ul className="divide-y divide-[#E4E8F1]">
        {announcements.map((item) => {
          const priorityMeta = PRIORITY_BADGE[item.priority];
          const needsAck = item.requires_acknowledgement && !item.acknowledged;

          return (
            <li
              key={item.id}
              className="flex flex-col gap-3 py-3.5 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-sans text-sm font-semibold text-[#17243D]">
                    {item.title}
                  </h3>
                  <StatusBadge
                    variant={priorityMeta.variant}
                    showDot={item.priority !== "normal"}
                  >
                    {priorityMeta.label}
                  </StatusBadge>
                </div>
                <p className="mt-1 text-xs text-[#64748B]">
                  Published {formatIstDate(item.publish_at)}
                </p>
              </div>

              <div className="flex shrink-0 items-center gap-2">
                {needsAck ? (
                  <button
                    type="button"
                    disabled={busyId === item.id}
                    onClick={() => void handleAck(item.id)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#1648C7] px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-[#2563D9] disabled:opacity-60"
                  >
                    <CheckCheck className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{busyId === item.id ? "Saving..." : "Acknowledge"}</span>
                  </button>
                ) : item.requires_acknowledgement && item.acknowledged ? (
                  <StatusBadge variant="success">Acknowledged</StatusBadge>
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>
    </SectionCard>
  );
}
