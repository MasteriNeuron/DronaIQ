import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  FileText,
  Search,
  Send,
  XCircle,
} from "lucide-react";
import { CommsEmptyState } from "./CommsEmptyState";
import { extractTemplateVariables, formatIstDate } from "./format";
import type {
  CommsChannel,
  CommsTemplateItem,
  TemplateApprovalStatus,
} from "./types";

export interface CommsTemplateCatalogProps {
  templates: readonly CommsTemplateItem[];
  templatesAvailable: boolean;
  channelFilter: CommsChannel | "all";
  statusFilter: TemplateApprovalStatus | "all";
  searchQuery: string;
  canDispatch?: boolean;
  onChangeChannelFilter: (v: CommsChannel | "all") => void;
  onChangeStatusFilter: (v: TemplateApprovalStatus | "all") => void;
  onChangeSearch: (v: string) => void;
  onSelectForCompose: (template: CommsTemplateItem) => void;
}

const APPROVAL_META: Record<
  TemplateApprovalStatus,
  { label: string; className: string }
> = {
  approved: {
    label: "Approved",
    className: "border-[#087F63]/35 bg-[#DDF3E9] text-[#087F63]",
  },
  pending: {
    label: "Pending Review",
    className: "border-[#B45309]/35 bg-[#FFF2DA] text-[#B45309]",
  },
  rejected: {
    label: "Rejected",
    className: "border-[#B91C1C]/35 bg-[#FCE9E5] text-[#B91C1C]",
  },
  draft: {
    label: "Draft",
    className: "border-[#E1EAE6] bg-[#EEF2F6] text-[#475569]",
  },
};

function renderApprovalIcon(status: TemplateApprovalStatus) {
  if (status === "approved") {
    return <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" />;
  }
  if (status === "pending") {
    return <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />;
  }
  if (status === "rejected") {
    return <XCircle className="h-3 w-3 shrink-0" aria-hidden="true" />;
  }
  return <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />;
}

export function CommsTemplateCatalog({
  templates,
  templatesAvailable,
  channelFilter,
  statusFilter,
  searchQuery,
  canDispatch = true,
  onChangeChannelFilter,
  onChangeStatusFilter,
  onChangeSearch,
  onSelectForCompose,
}: CommsTemplateCatalogProps) {
  const q = searchQuery.trim().toLowerCase();

  const filtered = templates.filter((tpl) => {
    if (channelFilter !== "all" && tpl.channel !== channelFilter) return false;
    if (statusFilter !== "all" && tpl.approvalStatus !== statusFilter) return false;
    if (!q) return true;
    const idField =
      tpl.channel === "sms"
        ? `${tpl.dltSenderId ?? ""} ${tpl.dltTemplateId ?? ""}`
        : tpl.whatsappTemplateName ?? "";
    return (
      tpl.name.toLowerCase().includes(q) ||
      tpl.category.toLowerCase().includes(q) ||
      idField.toLowerCase().includes(q)
    );
  });

  return (
    <section
      aria-labelledby="comms-templates-heading"
      className="rounded-3xl border border-[#E1EAE6] bg-white p-5 shadow-xs sm:p-6"
    >
      <div className="flex flex-col gap-4 border-b border-[#E1EAE6] pb-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-widest text-[#0F746C]">
            Approved Content Registry
          </p>
          <h2
            id="comms-templates-heading"
            className="mt-1 text-xl font-bold text-[#202B45]"
          >
            Communication Template Library
          </h2>
          <p className="mt-0.5 text-xs text-[#64748B]">
            Only templates with confirmed provider approval can proceed to dispatch.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[#64748B]"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => onChangeSearch(e.target.value)}
              aria-label="Search communication templates"
              placeholder="Search template or ID..."
              className="rounded-xl border border-[#E1EAE6] bg-[#F5F8F7] py-2 pr-3 pl-8 text-xs text-[#202B45] focus:border-[#00A99D] focus:bg-white focus:outline-none"
            />
          </div>

          <label>
            <span className="sr-only">Filter templates by channel</span>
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
            <span className="sr-only">Filter templates by approval status</span>
            <select
              value={statusFilter}
              onChange={(e) =>
                onChangeStatusFilter(
                  e.target.value as TemplateApprovalStatus | "all"
                )
              }
              className="rounded-xl border border-[#E1EAE6] bg-white px-3 py-2 text-xs font-semibold text-[#202B45]"
            >
              <option value="all">All Statuses</option>
              <option value="approved">Approved</option>
              <option value="pending">Pending Review</option>
              <option value="rejected">Rejected</option>
              <option value="draft">Draft</option>
            </select>
          </label>
        </div>
      </div>

      {!templatesAvailable ? (
        <div className="mt-5">
          <CommsEmptyState
            title="Template registry unavailable"
            message="Communication templates could not be loaded from the backend right now."
            icon={<FileText className="h-5 w-5" aria-hidden="true" />}
          />
        </div>
      ) : filtered.length === 0 ? (
        <div className="mt-5">
          <CommsEmptyState
            title="No approved communication templates are available in this channel yet."
            message="Switch channels, clear active search filters, or register approved TRAI DLT / WhatsApp templates."
            icon={<FileText className="h-5 w-5" aria-hidden="true" />}
          />
        </div>
      ) : (
        <div className="mt-5 grid gap-4 md:grid-cols-2">
          {filtered.map((tpl) => {
            const meta = APPROVAL_META[tpl.approvalStatus];
            const varCount = extractTemplateVariables(tpl).length;
            const isApproved = tpl.approvalStatus === "approved";

            return (
              <article
                key={tpl.id}
                className="flex flex-col justify-between rounded-2xl border border-[#E1EAE6] bg-white p-5 shadow-xs transition hover:border-[#00A99D]/55"
              >
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${meta.className}`}
                      >
                        {renderApprovalIcon(tpl.approvalStatus)}
                        <span>{meta.label}</span>
                      </span>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                          tpl.channel === "sms"
                            ? "bg-[#E2F8EF] text-[#0F746C]"
                            : "bg-[#E5F7F7] text-[#0F746C]"
                        }`}
                      >
                        {tpl.channel === "sms" ? "TRAI DLT SMS" : "WhatsApp"}
                      </span>
                      <span className="rounded-full bg-[#F5F8F7] px-2.5 py-0.5 text-[11px] font-medium text-[#64748B]">
                        {tpl.category} · {tpl.language.toUpperCase()}
                      </span>
                    </div>
                  </div>

                  <h3 className="mt-3 text-base font-bold text-[#202B45]">
                    {tpl.name}
                  </h3>

                  {/* Channel-strict identifier metadata */}
                  <p className="mt-1 font-mono text-[11px] text-[#64748B]">
                    {tpl.channel === "sms"
                      ? [
                          tpl.dltSenderId ? `Sender: ${tpl.dltSenderId}` : null,
                          tpl.dltTemplateId
                            ? `DLT ID: ${tpl.dltTemplateId}`
                            : null,
                        ]
                          .filter(Boolean)
                          .join(" · ") || "DLT identifiers missing"
                      : tpl.whatsappTemplateName
                        ? `Meta Name: ${tpl.whatsappTemplateName}`
                        : "Meta template identifier"}
                  </p>

                  <p className="mt-2.5 line-clamp-3 rounded-xl border border-[#E1EAE6] bg-[#F5F8F7]/70 p-3 text-xs leading-relaxed text-[#202B45]">
                    {tpl.body}
                  </p>
                </div>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[#E1EAE6] pt-3 text-xs">
                  <div className="text-[#64748B] tabular-nums">
                    <span>{varCount} variable{varCount === 1 ? "" : "s"}</span>
                    <span className="mx-1.5">·</span>
                    <span>Updated {formatIstDate(tpl.updatedAt)}</span>
                  </div>

                  {canDispatch && isApproved ? (
                    <button
                      type="button"
                      onClick={() => onSelectForCompose(tpl)}
                      className="inline-flex items-center gap-1.5 rounded-full bg-[#0F746C] px-4 py-1.5 text-xs font-semibold text-white transition hover:bg-[#183A37]"
                    >
                      <Send className="h-3 w-3" aria-hidden="true" />
                      <span>Use in Composer</span>
                    </button>
                  ) : (
                    <span className="text-[11px] font-semibold text-[#475569]">
                      {isApproved ? "View Only" : "Not Approved for Dispatch"}
                    </span>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
