import { MessageSquare, ReceiptIndianRupee } from "lucide-react";
import { PortalEmptyState } from "@/components/portal/PortalEmptyState";
import { SectionCard } from "@/components/portal/SectionCard";
import { StatusBadge, type StatusBadgeVariant } from "@/components/portal/StatusBadge";
import { formatInrFromPaise, formatIstDateTime } from "@/lib/portal/format";
import type { ParentConversationItem, ParentPaymentOrderItem } from "./types";

export interface PaymentsAndMessagesSectionProps {
  childName: string;
  childPayments: readonly ParentPaymentOrderItem[];
  paymentsUnavailableReason: string | null;
  childConversations: readonly ParentConversationItem[];
  allConversationsCount: number;
  conversationsUnavailableReason: string | null;
  unreadMessagesCount: number;
}

const ORDER_STATUS: Record<string, { label: string; variant: StatusBadgeVariant }> = {
  captured: { label: "Paid", variant: "success" },
  authorized: { label: "Authorized", variant: "info" },
  created: { label: "Pending", variant: "warning" },
  pending: { label: "Pending", variant: "warning" },
  failed: { label: "Failed", variant: "danger" },
  refunded: { label: "Refunded", variant: "neutral" },
  partially_refunded: { label: "Partial refund", variant: "warning" },
};

const CONV_STATUS: Record<string, StatusBadgeVariant> = {
  open: "info",
  closed: "neutral",
  muted: "warning",
};

export function PaymentsAndMessagesSection({
  childName,
  childPayments,
  paymentsUnavailableReason,
  childConversations,
  allConversationsCount,
  conversationsUnavailableReason,
  unreadMessagesCount,
}: PaymentsAndMessagesSectionProps) {
  const visiblePayments = childPayments.slice(0, 6);

  return (
    <div id="payments-messages" className="grid grid-cols-1 gap-6 lg:grid-cols-2">
      {/* Payment History & Order References */}
      <SectionCard
        title="Payment History & References"
        description={`Fee payment gateway orders recorded for ${childName}`}
        empty={{
          isEmpty: Boolean(paymentsUnavailableReason) || visiblePayments.length === 0,
          content: paymentsUnavailableReason ? (
            <PortalEmptyState
              icon={<ReceiptIndianRupee className="h-5 w-5 text-[#F59A3A]" />}
              title="Payment records unavailable"
              message={paymentsUnavailableReason}
            />
          ) : (
            <PortalEmptyState
              icon={<ReceiptIndianRupee className="h-5 w-5 text-[#2563D9]" />}
              title="No fee payment orders found"
              message={`No fee gateway orders have been initiated for ${childName} yet.`}
            />
          ),
        }}
        className="rounded-[20px] border-[#E4E8F1]"
      >
        <ul className="space-y-2.5">
          {visiblePayments.map((order) => {
            const meta = ORDER_STATUS[order.status] ?? {
              label: order.status,
              variant: "neutral" as const,
            };
            return (
              <li
                key={order.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-[14px] border border-[#E4E8F1] bg-[#F5F6FA]/55 px-4 py-3"
              >
                <div className="min-w-0">
                  <p className="font-sans text-sm font-bold text-[#17243D] tabular-nums">
                    {formatInrFromPaise(order.amount_paise)}
                  </p>
                  <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-[#64748B]">
                    <span className="uppercase">{order.provider}</span>
                    {order.provider_order_id ? (
                      <span className="font-mono text-[11px]">{order.provider_order_id}</span>
                    ) : null}
                  </div>
                </div>

                <div className="flex shrink-0 flex-col items-end gap-1">
                  <StatusBadge variant={meta.variant}>{meta.label}</StatusBadge>
                  <span className="text-[11px] text-[#64748B] tabular-nums">
                    {formatIstDateTime(order.captured_at ?? order.created_at)}
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
      </SectionCard>

      {/* Parent–Teacher Conversations */}
      <SectionCard
        title="Parent–Teacher Messages"
        description={
          childConversations.length > 0
            ? `Conversations for ${childName}`
            : allConversationsCount > 0
              ? `No conversations for ${childName} (${allConversationsCount} across family)`
              : "Messages with your child's teachers"
        }
        action={
          <StatusBadge variant={unreadMessagesCount > 0 ? "warning" : "neutral"}>
            {unreadMessagesCount} unread
          </StatusBadge>
        }
        empty={{
          isEmpty: Boolean(conversationsUnavailableReason) || childConversations.length === 0,
          content: conversationsUnavailableReason ? (
            <PortalEmptyState
              icon={<MessageSquare className="h-5 w-5 text-[#F59A3A]" />}
              title="Messages unavailable"
              message={conversationsUnavailableReason}
            />
          ) : (
            <PortalEmptyState
              icon={<MessageSquare className="h-5 w-5 text-[#2563D9]" />}
              title="No parent–teacher conversations"
              message={`No messages have been exchanged for ${childName} yet.`}
            />
          ),
        }}
        className="rounded-[20px] border-[#E4E8F1]"
      >
        <ul className="space-y-2.5">
          {childConversations.map((conv) => {
            const hasUnread = conv.unread > 0;
            return (
              <li
                key={conv.id}
                className={`rounded-[14px] border p-3.5 ${
                  hasUnread
                    ? "border-[#D8E3FB] bg-[#EEF3FF]/70"
                    : "border-[#E4E8F1] bg-[#F5F6FA]/55"
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-sans text-sm font-semibold text-[#17243D]">
                        {conv.subject}
                      </p>
                      {hasUnread ? (
                        <span className="inline-flex items-center rounded-md bg-[#1648C7] px-2 py-0.5 text-[11px] font-semibold text-white tabular-nums">
                          {conv.unread} unread
                        </span>
                      ) : null}
                    </div>
                    <p className="mt-0.5 text-xs text-[#64748B]">{conv.student_name}</p>
                  </div>

                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <StatusBadge
                      variant={CONV_STATUS[conv.status.toLowerCase()] ?? "neutral"}
                      showDot={false}
                    >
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
    </div>
  );
}
