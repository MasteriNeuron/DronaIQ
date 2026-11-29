import {
  AlertCircle,
  CalendarClock,
  CheckCheck,
  CheckCircle2,
  Clock,
  Eye,
  History,
  Send,
  ShieldAlert,
} from "lucide-react";
import { CommsEmptyState } from "./CommsEmptyState";
import styles from "./CommsWorkspace.module.css";
import { formatIstDate, formatIstDateTime } from "./format";
import type {
  CommsChannel,
  CommsDispatchRecord,
  DispatchRecordStatus,
} from "./types";

export interface CommsDispatchHistoryCardProps {
  records: readonly CommsDispatchRecord[];
  historyAvailable: boolean;
  channelFilter: CommsChannel | "all";
  statusFilter: DispatchRecordStatus | "all";
  onChangeChannelFilter: (v: CommsChannel | "all") => void;
  onChangeStatusFilter: (v: DispatchRecordStatus | "all") => void;
}

const STATUS_META: Record<
  DispatchRecordStatus,
  { label: string; className: string }
> = {
  draft: {
    label: "Draft",
    className: "border-[#E1EAE6] bg-[#EEF2F6] text-[#475569]",
  },
  pending_approval: {
    label: "Awaiting Approval",
    className: "border-[#B45309]/35 bg-[#FFF2DA] text-[#B45309]",
  },
  scheduled: {
    label: "Scheduled",
    className: "border-[#B45309]/35 bg-[#FFF2DA] text-[#B45309]",
  },
  queued: {
    label: "Queued",
    className: "border-[#B45309]/35 bg-[#FFF2DA] text-[#B45309]",
  },
  dispatched: {
    label: "Dispatched to Provider",
    className: "border-[#00A99D]/35 bg-[#E5F7F7] text-[#0F746C]",
  },
  sent: {
    label: "Sent to Provider",
    className: "border-[#00A99D]/35 bg-[#E5F7F7] text-[#0F746C]",
  },
  delivered: {
    label: "Delivered",
    className: "border-[#087F63]/35 bg-[#DDF3E9] text-[#087F63]",
  },
  read: {
    label: "Read",
    className: "border-[#087F63]/35 bg-[#DDF3E9] text-[#087F63]",
  },
  failed: {
    label: "Failed",
    className: "border-[#B91C1C]/35 bg-[#FCE9E5] text-[#B91C1C]",
  },
  blocked: {
    label: "Blocked",
    className: "border-[#B91C1C]/35 bg-[#FCE9E5] text-[#B91C1C]",
  },
  blocked_low_balance: {
    label: "Blocked (Low Balance)",
    className: "border-[#B91C1C]/35 bg-[#FCE9E5] text-[#B91C1C]",
  },
  blocked_no_consent: {
    label: "Blocked (No Consent)",
    className: "border-[#B91C1C]/35 bg-[#FCE9E5] text-[#B91C1C]",
  },
};

function renderRecordIcon(status: DispatchRecordStatus) {
  if (status === "read") {
    return <Eye className="h-3 w-3 shrink-0" aria-hidden="true" />;
  }
  if (status === "delivered") {
    return <CheckCheck className="h-3 w-3 shrink-0" aria-hidden="true" />;
  }
  if (status === "sent" || status === "dispatched") {
    return <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" />;
  }
  if (status === "queued") {
    return (
      <span
        aria-hidden="true"
        className={`${styles.queuedDot} h-2 w-2 rounded-full bg-[#B45309]`}
      />
    );
  }
  if (status === "scheduled") {
    return <CalendarClock className="h-3 w-3 shrink-0" aria-hidden="true" />;
  }
  if (status === "pending_approval") {
    return <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />;
  }
  if (
    status === "blocked" ||
    status === "blocked_low_balance" ||
    status === "blocked_no_consent"
  ) {
    return <ShieldAlert className="h-3 w-3 shrink-0" aria-hidden="true" />;
  }
  if (status === "failed") {
    return <AlertCircle className="h-3 w-3 shrink-0" aria-hidden="true" />;
  }
  return <Send className="h-3 w-3 shrink-0" aria-hidden="true" />;
}

export function CommsDispatchHistoryCard({
  records,
  historyAvailable,
  channelFilter,
  statusFilter,
  onChangeChannelFilter,
  onChangeStatusFilter,
}: CommsDispatchHistoryCardProps) {
  const filtered = records.filter((rec) => {
    if (channelFilter !== "all" && rec.channel !== channelFilter) return false;
    if (statusFilter !== "all" && rec.status !== statusFilter) return false;
    return true;
  });

  // Group chronologically by IST date band
  const groups: Array<{ dateLabel: string; items: CommsDispatchRecord[] }> = [];
  for (const rec of filtered) {
    const bandDate = formatIstDate(
      rec.dispatchedAt ?? rec.scheduledAt ?? rec.createdAt
    );
    const existing = groups.find((g) => g.dateLabel === bandDate);
    if (existing) {
      existing.items.push(rec);
    } else {
      groups.push({ dateLabel: bandDate, items: [rec] });
    }
  }

  return (
    <section
      aria-labelledby="comms-history-heading"
      className="rounded-3xl border border-[#E1EAE6] bg-white p-5 shadow-xs sm:p-6"
    >
      <div className="flex flex-col gap-4 border-b border-[#E1EAE6] pb-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-widest text-[#0F746C]">
            Delivery &amp; Audit Timeline
          </p>
          <h2
            id="comms-history-heading"
            className="mt-1 text-xl font-bold text-[#202B45]"
          >
            Dispatch History
          </h2>
          <p className="mt-0.5 text-xs text-[#64748B]">
            Submission acceptance, delivery receipts, and blocked attempts remain
            distinct lifecycle states.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label>
            <span className="sr-only">Filter dispatch history by channel</span>
            <select
              value={channelFilter}
              onChange={(e) =>
                onChangeChannelFilter(e.target.value as CommsChannel | "all")
              }
              className="rounded-xl border border-[#E1EAE6] bg-white px-3 py-2 text-xs font-semibold text-[#202B45]"
            >
              <option value="all">All Channels</option>
              <option value="sms">TRAI DLT SMS</option>
              <option value="whatsapp">WhatsApp</option>
            </select>
          </label>

          <label>
            <span className="sr-only">Filter dispatch history by status</span>
            <select
              value={statusFilter}
              onChange={(e) =>
                onChangeStatusFilter(
                  e.target.value as DispatchRecordStatus | "all"
                )
              }
              className="rounded-xl border border-[#E1EAE6] bg-white px-3 py-2 text-xs font-semibold text-[#202B45]"
            >
              <option value="all">All Statuses</option>
              <option value="scheduled">Scheduled</option>
              <option value="queued">Queued</option>
              <option value="sent">Sent to Provider</option>
              <option value="delivered">Delivered</option>
              <option value="read">Read</option>
              <option value="failed">Failed</option>
              <option value="blocked">Blocked</option>
            </select>
          </label>
        </div>
      </div>

      {!historyAvailable ? (
        <div className="mt-5">
          <CommsEmptyState
            title="Dispatch history unavailable"
            message="Dispatch logs could not be loaded from the communication service."
            icon={<History className="h-5 w-5" aria-hidden="true" />}
          />
        </div>
      ) : groups.length === 0 ? (
        <div className="mt-5">
          <CommsEmptyState
            title="No dispatch records are available for this view."
            message="Approved broadcasts and message status updates will appear in this timeline once recorded."
            icon={<History className="h-5 w-5" aria-hidden="true" />}
          />
        </div>
      ) : (
        <div className="mt-5 space-y-6">
          {groups.map((group) => (
            <div key={group.dateLabel} className="space-y-3">
              <div className="inline-flex items-center rounded-full border border-[#E1EAE6] bg-[#F5F8F7] px-3 py-1 text-[11px] font-bold text-[#0F746C]">
                {group.dateLabel}
              </div>

              <ul className="space-y-3">
                {group.items.map((rec) => {
                  const meta = STATUS_META[rec.status] ?? STATUS_META.queued;
                  return (
                    <li
                      key={rec.id}
                      className="rounded-2xl border border-[#E1EAE6] bg-white p-4 shadow-xs"
                    >
                      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${meta.className}`}
                            >
                              {renderRecordIcon(rec.status)}
                              <span>{meta.label}</span>
                            </span>
                            <span className="rounded-full bg-[#E5F7F7] px-2.5 py-0.5 text-[11px] font-semibold text-[#0F746C]">
                              {rec.channel === "sms" ? "TRAI DLT SMS" : "WhatsApp"}
                            </span>
                            {typeof rec.recipientCount === "number" ? (
                              <span className="text-[11px] font-semibold text-[#64748B] tabular-nums">
                                {rec.recipientCount} recipient
                                {rec.recipientCount === 1 ? "" : "s"}
                              </span>
                            ) : null}
                          </div>

                          <h3 className="mt-2 text-sm font-bold text-[#202B45]">
                            {rec.templateName}
                          </h3>
                          <p className="mt-0.5 text-xs text-[#64748B]">
                            Audience: {rec.audienceLabel}
                          </p>
                          {rec.statusDetail?.trim() ? (
                            <p className="mt-1.5 text-xs text-[#202B45]">
                              {rec.statusDetail.trim()}
                            </p>
                          ) : null}
                        </div>

                        <div className="shrink-0 space-y-1 text-left text-xs text-[#64748B] sm:text-right">
                          {rec.dispatchedAt ? (
                            <p className="tabular-nums">
                              Sent: {formatIstDateTime(rec.dispatchedAt)}
                            </p>
                          ) : rec.scheduledAt ? (
                            <p className="tabular-nums">
                              Scheduled: {formatIstDateTime(rec.scheduledAt)}
                            </p>
                          ) : (
                            <p className="tabular-nums">
                              Created: {formatIstDateTime(rec.createdAt)}
                            </p>
                          )}

                          {rec.providerReference ? (
                            <p className="font-mono text-[11px] text-[#202B45]">
                              Ref: {rec.providerReference}
                            </p>
                          ) : null}
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
