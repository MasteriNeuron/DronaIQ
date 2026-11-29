import { MessageSquare } from "lucide-react";
import { PortalEmptyState } from "@/components/portal/PortalEmptyState";
import { SectionCard } from "@/components/portal/SectionCard";
import { StatusBadge, type StatusBadgeVariant } from "@/components/portal/StatusBadge";
import { formatIstDateTime } from "@/lib/portal/format";
import type { TeacherConversationItem } from "./types";

export interface ParentMessagesProps {
  conversations: readonly TeacherConversationItem[];
  unavailableReason: string | null;
  unreadCount: number;
}

const CONV_STATUS_VARIANT: Record<string, StatusBadgeVariant> = {
  open: "info",
  closed: "neutral",
  muted: "warning",
};

export function ParentMessages({
  conversations,
  unavailableReason,
  unreadCount,
}: ParentMessagesProps) {
  return (
    <SectionCard
      id="messages"
      title="Parent–Teacher Messages"
      description="Conversations linked to students in your assigned sections"
      action={
        <StatusBadge variant={unreadCount > 0 ? "warning" : "neutral"}>
          {unreadCount} unread
        </StatusBadge>
      }
      empty={{
        isEmpty: Boolean(unavailableReason) || conversations.length === 0,
        content: unavailableReason ? (
          <PortalEmptyState
            icon={<MessageSquare className="h-5 w-5 text-[#F59A3A]" />}
            title="Parent conversations unavailable"
            message={unavailableReason}
          />
        ) : (
          <PortalEmptyState
            icon={<MessageSquare className="h-5 w-5 text-[#2563D9]" />}
            title="No pending parent messages"
            message="Parent conversations for your classes will appear here."
          />
        ),
      }}
      className="rounded-[18px] border-[#E4E8F1]"
    >
      <ul className="space-y-2.5">
        {conversations.map((conv) => {
          const hasUnread = conv.unread > 0;
          const statusKey = conv.status.toLowerCase();

          return (
            <li
              key={conv.id}
              className={`rounded-[14px] border p-3.5 ${
                hasUnread
                  ? "border-[#D8E3FB] bg-[#EEF3FF]/65"
                  : "border-[#E4E8F1] bg-white"
              }`}
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-sans text-sm font-semibold text-[#17243D]">
                      {conv.student_name}
                    </span>
                    {hasUnread ? (
                      <span className="inline-flex items-center rounded-md bg-[#1648C7] px-2 py-0.5 text-[11px] font-semibold text-white tabular-nums">
                        {conv.unread} unread
                      </span>
                    ) : null}
                  </div>
                  <p className="mt-1 text-xs font-medium text-[#17243D]">{conv.subject}</p>
                </div>

                <div className="flex shrink-0 flex-col items-end gap-1">
                  <StatusBadge variant={CONV_STATUS_VARIANT[statusKey] ?? "neutral"} showDot={false}>
                    {conv.status}
                  </StatusBadge>
                  <span className="text-[11px] text-[#64748B] tabular-nums">
                    {formatIstDateTime(conv.last_message_at)}
                  </span>
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </SectionCard>
  );
}
