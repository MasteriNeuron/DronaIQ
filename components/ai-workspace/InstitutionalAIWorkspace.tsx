"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AlertTriangle, RefreshCw, ShieldAlert, Sparkles } from "lucide-react";
import { PortalApiError } from "@/lib/portal/api";
import { AIGovernanceQuotaPanel } from "./AIGovernanceQuotaPanel";
import { AIProviderSettingsPanel } from "./AIProviderSettingsPanel";
import { AIProposalDetailDrawer } from "./AIProposalDetailDrawer";
import { AIProposalsQueue } from "./AIProposalsQueue";
import { fetchAiProposals, fetchAiUsageAndQuota } from "./api";
import { ExecutiveBriefPanel } from "./ExecutiveBriefPanel";
import { NaturalLanguageMisBar } from "./NaturalLanguageMisBar";
import type {
  AiActionProposal,
  AiLanguage,
  AiQuotaState,
  AiUsageResponse,
  ProposalStatus,
  ProposalType,
} from "./types";

export interface InstitutionalAIWorkspaceProps {
  schoolName?: string;
  canManage?: boolean;
  className?: string;
}

export function InstitutionalAIWorkspace({
  schoolName,
  canManage = true,
  className = "",
}: InstitutionalAIWorkspaceProps) {
  const [language, setLanguage] = useState<AiLanguage>("en");

  const [proposals, setProposals] = useState<AiActionProposal[]>([]);
  const [proposalsLoading, setProposalsLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<ProposalStatus | "all">("all");
  const [typeFilter, setTypeFilter] = useState<ProposalType | "all">("all");

  const [usageData, setUsageData] = useState<AiUsageResponse | null>(null);
  const [usageLoading, setUsageLoading] = useState(true);

  const [activeProposal, setActiveProposal] = useState<AiActionProposal | null>(
    null
  );

  const [authState, setAuthState] = useState<"ok" | "unauthorized" | "forbidden">(
    "ok"
  );
  const [loadError, setLoadError] = useState<string | null>(null);

  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadWorkspace = useCallback(
    async (signal?: AbortSignal) => {
      const filter = {
        ...(statusFilter === "all" ? {} : { status: statusFilter }),
        ...(typeFilter === "all" ? {} : { proposal_type: typeFilter }),
        limit: 100,
      };

      const [propRes, usageRes] = await Promise.allSettled([
        fetchAiProposals(filter, signal),
        fetchAiUsageAndQuota({ signal }),
      ]);

      if (!mountedRef.current) return;

      setLoadError(null);
      setAuthState("ok");

      if (propRes.status === "fulfilled") {
        setProposals(propRes.value.items ?? []);
      } else if (propRes.reason instanceof PortalApiError) {
        if (propRes.reason.kind === "unauthorized") {
          setAuthState("unauthorized");
          return;
        }
        if (propRes.reason.kind === "forbidden") {
          setAuthState("forbidden");
          return;
        }
        setLoadError(propRes.reason.message);
      } else if (
        !(
          propRes.reason instanceof DOMException &&
          propRes.reason.name === "AbortError"
        )
      ) {
        setLoadError("Unable to load AI workspace proposals.");
      }

      if (usageRes.status === "fulfilled") {
        setUsageData(usageRes.value);
      } else if (
        usageRes.reason instanceof PortalApiError &&
        usageRes.reason.kind === "unauthorized"
      ) {
        setAuthState("unauthorized");
        return;
      }

      setProposalsLoading(false);
      setUsageLoading(false);
    },
    [statusFilter, typeFilter]
  );

  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    async function run() {
      const filter = {
        ...(statusFilter === "all" ? {} : { status: statusFilter }),
        ...(typeFilter === "all" ? {} : { proposal_type: typeFilter }),
        limit: 100,
      };

      const [propRes, usageRes] = await Promise.allSettled([
        fetchAiProposals(filter, controller.signal),
        fetchAiUsageAndQuota({ signal: controller.signal }),
      ]);

      if (!active || !mountedRef.current) return;

      setLoadError(null);
      setAuthState("ok");

      if (propRes.status === "fulfilled") {
        setProposals(propRes.value.items ?? []);
      } else if (propRes.reason instanceof PortalApiError) {
        if (propRes.reason.kind === "unauthorized") {
          setAuthState("unauthorized");
          return;
        }
        if (propRes.reason.kind === "forbidden") {
          setAuthState("forbidden");
          return;
        }
        setLoadError(propRes.reason.message);
      } else if (
        !(
          propRes.reason instanceof DOMException &&
          propRes.reason.name === "AbortError"
        )
      ) {
        setLoadError("Unable to load AI workspace proposals.");
      }

      if (usageRes.status === "fulfilled") {
        setUsageData(usageRes.value);
      } else if (
        usageRes.reason instanceof PortalApiError &&
        usageRes.reason.kind === "unauthorized"
      ) {
        setAuthState("unauthorized");
        return;
      }

      setProposalsLoading(false);
      setUsageLoading(false);
    }

    void run();
    return () => {
      active = false;
      controller.abort();
    };
  }, [statusFilter, typeFilter]);

  const handleUnauthorized = useCallback(() => {
    setAuthState("unauthorized");
  }, []);

  function handleProposalUpdated(updated: AiActionProposal) {
    setProposals((prev) =>
      prev.map((item) => (item.id === updated.id ? updated : item))
    );
    setActiveProposal(updated);
    void loadWorkspace();
  }

  function handleQuotaUpdated(nextQuota: AiQuotaState) {
    setUsageData((prev) => (prev ? { ...prev, quota: nextQuota } : prev));
  }

  if (authState === "unauthorized") {
    return (
      <div
        className={`rounded-3xl border border-[#E4E8F1] bg-white p-8 text-center shadow-xs ${className}`}
      >
        <ShieldAlert className="mx-auto h-8 w-8 text-[#5867D9]" aria-hidden="true" />
        <h2 className="mt-3 text-lg font-bold text-[#202B45]">Session Expired</h2>
        <p className="mt-1.5 text-sm text-[#64748B]">
          Your authenticated school session has expired. Please sign in again.
        </p>
        <Link
          href="/login"
          className="mt-5 inline-flex items-center rounded-full bg-[#4958C8] px-5 py-2.5 text-xs font-semibold text-white transition hover:bg-[#5867D9]"
        >
          Sign In to Portal
        </Link>
      </div>
    );
  }

  if (authState === "forbidden") {
    return (
      <div
        className={`rounded-3xl border border-[#E56E70]/45 bg-[#FCE9E5]/60 p-8 text-center ${className}`}
      >
        <ShieldAlert className="mx-auto h-8 w-8 text-[#B91C1C]" aria-hidden="true" />
        <h2 className="mt-3 text-lg font-bold text-[#202B45]">
          Access Not Permitted
        </h2>
        <p className="mt-1.5 text-sm text-[#64748B]">
          Institutional AI Workspace requires authorised access with the Institutional AI
          Orchestrator entitlement active.
        </p>
      </div>
    );
  }

  const latestSavedBrief =
    proposals.find((p) => p.proposal_type === "executive_brief") ?? null;
  const draftCount = proposals.filter((p) => p.status === "draft").length;

  return (
    <div className={`space-y-6 bg-[#F3F5FB] text-[#202B45] ${className}`}>
      {/* Executive Glass Workspace Header */}
      <header className="sticky top-2 z-20 rounded-2xl border border-white/70 bg-white/75 px-5 py-4 shadow-sm backdrop-blur-xl sm:px-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-[#101B36] text-[#9278E8]">
                <Sparkles className="h-4 w-4" aria-hidden="true" />
              </span>
              <h1 className="text-xl font-bold tracking-tight text-[#202B45] sm:text-2xl">
                Institutional AI Workspace
              </h1>
              {schoolName?.trim() ? (
                <span className="inline-flex items-center rounded-full border border-[#E4E8F1] bg-[#F3F5FB] px-3 py-0.5 text-xs font-semibold text-[#293B69]">
                  {schoolName.trim()}
                </span>
              ) : null}
            </div>
            <p className="mt-1 text-xs text-[#64748B]">
              Your institution&apos;s intelligence, insights and decision support.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {draftCount > 0 ? (
              <span className="inline-flex items-center rounded-full border border-[#E6A23C]/50 bg-[#FFF2DA] px-3 py-1.5 text-xs font-semibold text-[#9A5B04] tabular-nums">
                {draftCount} pending review
              </span>
            ) : null}

            <button
              type="button"
              onClick={() => void loadWorkspace()}
              disabled={proposalsLoading}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#E4E8F1] bg-white px-3.5 py-2 text-xs font-semibold text-[#202B45] transition hover:border-[#4958C8] hover:text-[#4958C8] disabled:opacity-60"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Refresh</span>
            </button>
          </div>
        </div>
      </header>

      {loadError ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E56E70]/55 bg-[#FCE9E5] px-5 py-4 text-xs font-semibold text-[#B91C1C]"
        >
          <span className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
            {loadError}
          </span>
          <button
            type="button"
            onClick={() => void loadWorkspace()}
            className="rounded-full bg-white px-3.5 py-1.5 text-xs font-semibold text-[#202B45]"
          >
            Retry
          </button>
        </div>
      ) : null}

      {/* Section 1: Daily Executive Brief Hero */}
      <ExecutiveBriefPanel
        language={language}
        latestSavedBrief={latestSavedBrief}
        onBriefGenerated={() => {
          void loadWorkspace();
        }}
        onInspectProposal={setActiveProposal}
        onUnauthorized={handleUnauthorized}
      />

      {/* Section 2: Natural-Language MIS */}
      <NaturalLanguageMisBar
        language={language}
        onChangeLanguage={setLanguage}
        onUnauthorized={handleUnauthorized}
      />

      {/* Section 3: AI Proposals Queue */}
      <AIProposalsQueue
        proposals={proposals}
        loading={proposalsLoading}
        statusFilter={statusFilter}
        typeFilter={typeFilter}
        onChangeStatusFilter={setStatusFilter}
        onChangeTypeFilter={setTypeFilter}
        onInspectProposal={setActiveProposal}
      />

      {/* Section 4: AI Governance, Quota & Knowledge Sync */}
      <AIGovernanceQuotaPanel
        usageData={usageData}
        loading={usageLoading}
        canManage={canManage}
        onQuotaUpdated={handleQuotaUpdated}
        onUnauthorized={handleUnauthorized}
      />

      {/* Section 5: the school's own AI provider keys (principal only; the API enforces it too) */}
      {canManage ? <AIProviderSettingsPanel onUnauthorized={handleUnauthorized} /> : null}

      {/* Slide-over Proposal Inspector Drawer */}
      <AIProposalDetailDrawer
        proposal={activeProposal}
        canManage={canManage}
        onClose={() => setActiveProposal(null)}
        onProposalUpdated={handleProposalUpdated}
        onConflictRefresh={async () => {
          await loadWorkspace();
          const refreshed = await fetchAiProposals({ limit: 100 });
          const latest = refreshed.items.find((i) => i.id === activeProposal?.id);
          if (latest) setActiveProposal(latest);
        }}
      />
    </div>
  );
}
