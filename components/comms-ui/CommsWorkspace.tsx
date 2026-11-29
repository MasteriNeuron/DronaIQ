"use client";

import { useState } from "react";
import Link from "next/link";
import { AlertCircle, RefreshCw, ShieldAlert } from "lucide-react";
import { CommsChannelHeader } from "./CommsChannelHeader";
import { CommsChannelSelector } from "./CommsChannelSelector";
import { CommsComplianceStrip } from "./CommsComplianceStrip";
import { CommsDispatchDrawer } from "./CommsDispatchDrawer";
import { CommsDispatchHistoryCard } from "./CommsDispatchHistoryCard";
import { CommsSkeleton } from "./CommsSkeleton";
import { CommsTemplateCatalog } from "./CommsTemplateCatalog";
import styles from "./CommsWorkspace.module.css";
import type {
  CommsChannel,
  CommsTemplateItem,
  CommsWorkspaceProps,
  DispatchRecordStatus,
  TemplateApprovalStatus,
} from "./types";

export function CommsWorkspace({
  schoolName,
  academicSession,
  contextLabel,
  canDispatch = true,
  compliance,
  complianceAvailable = true,
  templates,
  templatesAvailable = true,
  audiences,
  dispatchHistory,
  historyAvailable = true,
  loading = false,
  refreshing = false,
  errorMessage = null,
  staleErrorMessage = null,
  authState = "ok",
  onRefresh,
  onRetry,
  onDispatchMessage,
  className = "",
}: CommsWorkspaceProps) {
  const [selectedChannel, setSelectedChannel] = useState<CommsChannel>("sms");
  const [catalogChannelFilter, setCatalogChannelFilter] = useState<
    CommsChannel | "all"
  >("all");
  const [catalogStatusFilter, setCatalogStatusFilter] = useState<
    TemplateApprovalStatus | "all"
  >("all");
  const [catalogSearch, setCatalogSearch] = useState("");

  const [historyChannelFilter, setHistoryChannelFilter] = useState<
    CommsChannel | "all"
  >("all");
  const [historyStatusFilter, setHistoryStatusFilter] = useState<
    DispatchRecordStatus | "all"
  >("all");

  const [composerOpen, setComposerOpen] = useState(false);
  const [composerTemplate, setComposerTemplate] =
    useState<CommsTemplateItem | null>(null);

  if (authState === "unauthorized") {
    return (
      <div
        className={`rounded-3xl border border-[#E1EAE6] bg-white p-8 text-center shadow-xs ${className}`}
      >
        <ShieldAlert
          className="mx-auto h-8 w-8 text-[#0F746C]"
          aria-hidden="true"
        />
        <h2 className="mt-3 text-lg font-bold text-[#202B45]">Session Expired</h2>
        <p className="mt-1.5 text-sm text-[#64748B]">
          Your authenticated school session has expired. Please sign in to access
          DronaIQ Comms.
        </p>
        <Link
          href="/login"
          className="mt-5 inline-flex items-center rounded-full bg-[#0F746C] px-5 py-2.5 text-xs font-semibold text-white transition hover:bg-[#183A37]"
        >
          Sign In to Portal
        </Link>
      </div>
    );
  }

  if (authState === "forbidden") {
    return (
      <div
        className={`rounded-3xl border border-[#B91C1C]/35 bg-[#FCE9E5]/60 p-8 text-center ${className}`}
      >
        <ShieldAlert
          className="mx-auto h-8 w-8 text-[#B91C1C]"
          aria-hidden="true"
        />
        <h2 className="mt-3 text-lg font-bold text-[#202B45]">
          Access Not Permitted
        </h2>
        <p className="mt-1.5 text-sm text-[#64748B]">
          Communication templates and broadcast dispatch require authorised
          communication permissions.
        </p>
      </div>
    );
  }

  const smsApprovedCount = templates.filter(
    (t) => t.channel === "sms" && t.approvalStatus === "approved"
  ).length;
  const whatsappApprovedCount = templates.filter(
    (t) => t.channel === "whatsapp" && t.approvalStatus === "approved"
  ).length;

  function handleChannelSelect(channel: CommsChannel) {
    setSelectedChannel(channel);
    setCatalogChannelFilter(channel);
  }

  function handleSelectTemplateForCompose(template: CommsTemplateItem) {
    setSelectedChannel(template.channel);
    setComposerTemplate(template);
    setComposerOpen(true);
  }

  return (
    <div
      className={`${styles.canvasGlow} space-y-6 rounded-3xl bg-[#F5F8F7] p-4 text-[#202B45] sm:p-6 ${className}`}
    >
      <CommsChannelHeader
        schoolName={schoolName}
        academicSession={academicSession}
        contextLabel={contextLabel}
        compliance={compliance}
        canDispatch={canDispatch}
        onRefresh={onRefresh}
        refreshing={refreshing}
        onOpenComposer={
          canDispatch
            ? () => {
                setComposerTemplate(null);
                setComposerOpen(true);
              }
            : undefined
        }
      />

      {staleErrorMessage ? (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#B45309]/35 bg-[#FFF2DA] px-5 py-3.5 text-xs font-semibold text-[#B45309]"
        >
          <span>
            Showing previously loaded communication records ({staleErrorMessage}).
          </span>
          {onRetry ? (
            <button
              type="button"
              onClick={onRetry}
              className="inline-flex items-center gap-1.5 rounded-full bg-white px-3.5 py-1.5 text-xs font-semibold text-[#202B45]"
            >
              <RefreshCw className="h-3 w-3" aria-hidden="true" />
              <span>Retry Refresh</span>
            </button>
          ) : null}
        </div>
      ) : null}

      {loading ? (
        <CommsSkeleton />
      ) : errorMessage && templates.length === 0 && dispatchHistory.length === 0 ? (
        <div
          role="alert"
          className="rounded-3xl border border-[#B91C1C]/35 bg-white p-8 text-center shadow-xs"
        >
          <AlertCircle
            className="mx-auto h-8 w-8 text-[#B91C1C]"
            aria-hidden="true"
          />
          <h2 className="mt-3 text-lg font-bold text-[#202B45]">
            Unable to Load DronaIQ Comms
          </h2>
          <p className="mt-1.5 text-sm text-[#64748B]">{errorMessage}</p>
          {onRetry ? (
            <button
              type="button"
              onClick={onRetry}
              className="mt-5 inline-flex items-center gap-1.5 rounded-full bg-[#0F746C] px-5 py-2.5 text-xs font-semibold text-white transition hover:bg-[#183A37]"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Retry</span>
            </button>
          ) : null}
        </div>
      ) : (
        <>
          <CommsComplianceStrip
            compliance={compliance}
            available={complianceAvailable}
          />

          <CommsChannelSelector
            selectedChannel={selectedChannel}
            onSelectChannel={handleChannelSelect}
            compliance={compliance}
            smsApprovedCount={smsApprovedCount}
            whatsappApprovedCount={whatsappApprovedCount}
          />

          <CommsTemplateCatalog
            templates={templates}
            templatesAvailable={templatesAvailable}
            channelFilter={catalogChannelFilter}
            statusFilter={catalogStatusFilter}
            searchQuery={catalogSearch}
            canDispatch={canDispatch}
            onChangeChannelFilter={setCatalogChannelFilter}
            onChangeStatusFilter={setCatalogStatusFilter}
            onChangeSearch={setCatalogSearch}
            onSelectForCompose={handleSelectTemplateForCompose}
          />

          <CommsDispatchHistoryCard
            records={dispatchHistory}
            historyAvailable={historyAvailable}
            channelFilter={historyChannelFilter}
            statusFilter={historyStatusFilter}
            onChangeChannelFilter={setHistoryChannelFilter}
            onChangeStatusFilter={setHistoryStatusFilter}
          />
        </>
      )}

      <CommsDispatchDrawer
        open={composerOpen}
        initialChannel={selectedChannel}
        initialTemplate={composerTemplate}
        templates={templates}
        audiences={audiences}
        compliance={compliance}
        canDispatch={canDispatch}
        onClose={() => setComposerOpen(false)}
        onDispatchMessage={onDispatchMessage}
      />
    </div>
  );
}
