"use client";

import { useState, type FormEvent } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Gauge,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import { PortalApiError } from "@/lib/portal/api";
import { formatIstDateTime } from "@/lib/portal/format";
import styles from "./AIWorkspace.module.css";
import { syncCircularsToKnowledgeBase, updateAiQuota } from "./api";
import type {
  AgentKey,
  AiQuotaState,
  AiUsageResponse,
  KnowledgeSyncResult,
} from "./types";

export interface AIGovernanceQuotaPanelProps {
  usageData: AiUsageResponse | null;
  loading?: boolean;
  canManage?: boolean;
  onQuotaUpdated: (nextQuota: AiQuotaState) => void;
  onUnauthorized?: () => void;
}

const ALL_AGENTS: readonly AgentKey[] = [
  "principal_intelligence",
  "teacher_assistant",
  "student_tutor",
  "parent_concierge",
  "admissions_public",
  "finance_intelligence",
  "operations_coordinator",
  "compliance_reviewer",
];

function formatNum(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return "—";
  return v.toLocaleString("en-IN");
}

export function AIGovernanceQuotaPanel({
  usageData,
  loading = false,
  canManage = true,
  onQuotaUpdated,
  onUnauthorized,
}: AIGovernanceQuotaPanelProps) {
  const [editingQuota, setEditingQuota] = useState(false);
  const [reqCapInput, setReqCapInput] = useState("");
  const [tokCapInput, setTokCapInput] = useState("");
  const [softWarnInput, setSoftWarnInput] = useState("80");
  const [hardCapEnabled, setHardCapEnabled] = useState(false);
  const [enabledAgents, setEnabledAgents] = useState<AgentKey[]>([...ALL_AGENTS]);

  const [savingQuota, setSavingQuota] = useState(false);
  const [quotaError, setQuotaError] = useState<string | null>(null);
  const [quotaSavedMsg, setQuotaSavedMsg] = useState<string | null>(null);

  const [syncing, setSyncing] = useState(false);
  const [syncResult, setSyncResult] = useState<{
    counts: KnowledgeSyncResult;
    syncedAt: string;
  } | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);

  function openQuotaEditor() {
    if (!usageData) return;
    const q = usageData.quota;
    setReqCapInput(
      q.monthly_request_cap !== null ? String(q.monthly_request_cap) : ""
    );
    setTokCapInput(
      q.monthly_token_cap !== null ? String(q.monthly_token_cap) : ""
    );
    setSoftWarnInput(String(q.soft_warning_pct ?? 80));
    setHardCapEnabled(Boolean(q.hard_cap_enabled));
    setEnabledAgents(
      q.enabled_agent_keys && q.enabled_agent_keys.length > 0
        ? [...q.enabled_agent_keys]
        : [...ALL_AGENTS]
    );
    setQuotaError(null);
    setQuotaSavedMsg(null);
    setEditingQuota(true);
  }

  function toggleAgent(agent: AgentKey) {
    setEnabledAgents((prev) =>
      prev.includes(agent) ? prev.filter((a) => a !== agent) : [...prev, agent]
    );
  }

  async function handleSaveQuota(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (savingQuota || !canManage) return;

    const reqCap =
      reqCapInput.trim() === "" ? null : Math.max(0, Math.trunc(Number(reqCapInput)));
    const tokCap =
      tokCapInput.trim() === "" ? null : Math.max(0, Math.trunc(Number(tokCapInput)));
    const softWarn = Math.max(1, Math.min(100, Math.trunc(Number(softWarnInput) || 80)));

    if (reqCap !== null && !Number.isFinite(reqCap)) {
      setQuotaError("Monthly request cap must be a valid whole number or blank.");
      return;
    }
    if (tokCap !== null && !Number.isFinite(tokCap)) {
      setQuotaError("Monthly token cap must be a valid whole number or blank.");
      return;
    }

    setSavingQuota(true);
    setQuotaError(null);
    setQuotaSavedMsg(null);
    try {
      const updated = await updateAiQuota({
        monthly_request_cap: reqCap,
        monthly_token_cap: tokCap,
        soft_warning_pct: softWarn,
        hard_cap_enabled: hardCapEnabled,
        enabled_agent_keys: enabledAgents,
      });
      onQuotaUpdated(updated);
      setEditingQuota(false);
      setQuotaSavedMsg("Saved AI monthly governance quota.");
    } catch (err) {
      if (err instanceof PortalApiError) {
        if (err.kind === "unauthorized") {
          onUnauthorized?.();
          return;
        }
        setQuotaError(err.message);
      } else {
        setQuotaError("Unable to update quota settings.");
      }
    } finally {
      setSavingQuota(false);
    }
  }

  async function handleSyncCirculars() {
    if (syncing || !canManage) return;
    setSyncing(true);
    setSyncError(null);
    try {
      const counts = await syncCircularsToKnowledgeBase();
      setSyncResult({ counts, syncedAt: new Date().toISOString() });
    } catch (err) {
      if (err instanceof PortalApiError) {
        if (err.kind === "unauthorized") {
          onUnauthorized?.();
          return;
        }
        setSyncError(err.message);
      } else {
        setSyncError("Unable to sync published circulars right now.");
      }
    } finally {
      setSyncing(false);
    }
  }

  if (loading) {
    return (
      <div className="grid gap-5 lg:grid-cols-12" aria-busy="true">
        <div className="h-56 animate-pulse rounded-3xl bg-white lg:col-span-7" />
        <div className="h-56 animate-pulse rounded-3xl bg-white lg:col-span-5" />
      </div>
    );
  }

  const quota = usageData?.quota;
  const totals = usageData?.usage.totals;
  const hasReqCap =
    typeof quota?.monthly_request_cap === "number" && quota.monthly_request_cap > 0;
  const hasTokCap =
    typeof quota?.monthly_token_cap === "number" && quota.monthly_token_cap > 0;

  return (
    <div className="grid gap-5 lg:grid-cols-12">
      {/* Left 7 cols: Live Usage & Quota Controls */}
      <section
        aria-labelledby="ai-quota-heading"
        className="rounded-3xl border border-[#E4E8F1] bg-white p-6 shadow-xs lg:col-span-7"
      >
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E4E8F1] pb-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-widest text-[#4958C8]">
              Governance &amp; Metering
            </p>
            <h2
              id="ai-quota-heading"
              className="mt-1 flex items-center gap-2 text-lg font-bold text-[#202B45]"
            >
              <Gauge className="h-4 w-4 text-[#4958C8]" aria-hidden="true" />
              <span>AI Usage &amp; Monthly Allowance</span>
            </h2>
          </div>

          {canManage && quota && !editingQuota ? (
            <button
              type="button"
              onClick={openQuotaEditor}
              className="rounded-full border border-[#E4E8F1] bg-[#F3F5FB] px-3.5 py-1.5 text-xs font-semibold text-[#202B45] transition hover:border-[#4958C8] hover:text-[#4958C8]"
            >
              Configure Quota
            </button>
          ) : null}
        </div>

        {quotaSavedMsg ? (
          <div
            role="status"
            className="mt-4 flex items-center gap-2 rounded-2xl border border-[#16A085]/45 bg-[#DDF3E9] px-4 py-3 text-xs font-semibold text-[#0F766E]"
          >
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{quotaSavedMsg}</span>
          </div>
        ) : null}

        {quotaError ? (
          <div
            role="alert"
            className="mt-4 flex items-center gap-2 rounded-2xl border border-[#E56E70]/55 bg-[#FCE9E5] px-4 py-3 text-xs font-semibold text-[#B91C1C]"
          >
            <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{quotaError}</span>
          </div>
        ) : null}

        {usageData && quota ? (
          editingQuota ? (
            <form onSubmit={handleSaveQuota} className="mt-4 space-y-4 text-xs">
              <div className="grid gap-3 sm:grid-cols-3">
                <label className="flex flex-col gap-1 font-semibold text-[#202B45]">
                  <span>Monthly Request Cap (blank = uncapped)</span>
                  <input
                    type="number"
                    min={0}
                    value={reqCapInput}
                    onChange={(e) => setReqCapInput(e.target.value)}
                    placeholder="Uncapped"
                    className="rounded-xl border border-[#E4E8F1] bg-white px-3 py-2 text-xs text-[#202B45] tabular-nums"
                  />
                </label>
                <label className="flex flex-col gap-1 font-semibold text-[#202B45]">
                  <span>Monthly Token Cap (blank = uncapped)</span>
                  <input
                    type="number"
                    min={0}
                    value={tokCapInput}
                    onChange={(e) => setTokCapInput(e.target.value)}
                    placeholder="Uncapped"
                    className="rounded-xl border border-[#E4E8F1] bg-white px-3 py-2 text-xs text-[#202B45] tabular-nums"
                  />
                </label>
                <label className="flex flex-col gap-1 font-semibold text-[#202B45]">
                  <span>Soft Warning % (1–100)</span>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={softWarnInput}
                    onChange={(e) => setSoftWarnInput(e.target.value)}
                    className="rounded-xl border border-[#E4E8F1] bg-white px-3 py-2 text-xs text-[#202B45] tabular-nums"
                  />
                </label>
              </div>

              <label className="inline-flex items-center gap-2 font-semibold text-[#202B45]">
                <input
                  type="checkbox"
                  checked={hardCapEnabled}
                  onChange={(e) => setHardCapEnabled(e.target.checked)}
                  className="h-4 w-4 rounded border-[#E4E8F1]"
                />
                <span>Enforce hard cap (block new AI tasks once cap is reached)</span>
              </label>

              <div>
                <p className="font-semibold text-[#202B45]">Enabled AI Agents</p>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  {ALL_AGENTS.map((agent) => (
                    <label
                      key={agent}
                      className="inline-flex items-center gap-2 rounded-xl border border-[#E4E8F1] bg-[#F3F5FB]/60 px-3 py-2 font-medium text-[#202B45]"
                    >
                      <input
                        type="checkbox"
                        checked={enabledAgents.includes(agent)}
                        onChange={() => toggleAgent(agent)}
                        className="h-3.5 w-3.5 rounded"
                      />
                      <span className="truncate">{agent.replace(/_/g, " ")}</span>
                    </label>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="submit"
                  disabled={savingQuota}
                  className="rounded-full bg-[#4958C8] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#5867D9] disabled:opacity-60"
                >
                  {savingQuota ? "Saving Quota..." : "Save Governance Quota"}
                </button>
                <button
                  type="button"
                  disabled={savingQuota}
                  onClick={() => setEditingQuota(false)}
                  className="rounded-full border border-[#E4E8F1] bg-white px-4 py-2 text-xs font-semibold text-[#202B45]"
                >
                  Cancel
                </button>
              </div>
            </form>
          ) : (
            <div className="mt-4 space-y-5">
              {/* Request & Token Allowance Meters */}
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="rounded-2xl border border-[#E4E8F1] bg-[#F3F5FB]/60 p-4">
                  <div className="flex items-baseline justify-between gap-2 text-xs">
                    <span className="font-semibold text-[#64748B]">Monthly Requests</span>
                    <span className="font-bold text-[#202B45] tabular-nums">
                      {formatNum(quota.used_requests)} /{" "}
                      {hasReqCap ? formatNum(quota.monthly_request_cap) : "Uncapped"}
                    </span>
                  </div>
                  {hasReqCap ? (
                    <progress
                      className={`${styles.quotaMeter} mt-2.5`}
                      value={Math.min(
                        quota.used_requests,
                        quota.monthly_request_cap ?? 0
                      )}
                      max={quota.monthly_request_cap ?? 1}
                      aria-label="Monthly AI request quota usage"
                    />
                  ) : (
                    <p className="mt-2 text-[11px] font-medium text-[#64748B]">
                      No monthly request ceiling configured.
                    </p>
                  )}
                </div>

                <div className="rounded-2xl border border-[#E4E8F1] bg-[#F3F5FB]/60 p-4">
                  <div className="flex items-baseline justify-between gap-2 text-xs">
                    <span className="font-semibold text-[#64748B]">Monthly Tokens</span>
                    <span className="font-bold text-[#202B45] tabular-nums">
                      {formatNum(quota.used_tokens)} /{" "}
                      {hasTokCap ? formatNum(quota.monthly_token_cap) : "Uncapped"}
                    </span>
                  </div>
                  {hasTokCap ? (
                    <progress
                      className={`${styles.quotaMeter} mt-2.5`}
                      value={Math.min(quota.used_tokens, quota.monthly_token_cap ?? 0)}
                      max={quota.monthly_token_cap ?? 1}
                      aria-label="Monthly AI token quota usage"
                    />
                  ) : (
                    <p className="mt-2 text-[11px] font-medium text-[#64748B]">
                      No monthly token ceiling configured.
                    </p>
                  )}
                </div>
              </div>

              {/* 30-Day Totals Strip */}
              {totals ? (
                <dl className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
                  <div className="rounded-xl border border-[#E4E8F1] p-3">
                    <dt className="text-[#64748B]">Avg Latency</dt>
                    <dd className="mt-0.5 font-bold text-[#202B45] tabular-nums">
                      {formatNum(totals.avg_latency_ms)} ms
                    </dd>
                  </div>
                  <div className="rounded-xl border border-[#E4E8F1] p-3">
                    <dt className="text-[#64748B]">Fallbacks</dt>
                    <dd className="mt-0.5 font-bold text-[#202B45] tabular-nums">
                      {formatNum(totals.fallbacks)}
                    </dd>
                  </div>
                  <div className="rounded-xl border border-[#E4E8F1] p-3">
                    <dt className="text-[#64748B]">Refused / Quota</dt>
                    <dd className="mt-0.5 font-bold text-[#9A5B04] tabular-nums">
                      {formatNum(totals.refused)}
                    </dd>
                  </div>
                  <div className="rounded-xl border border-[#E4E8F1] p-3">
                    <dt className="text-[#64748B]">Hard Cap</dt>
                    <dd className="mt-0.5 font-bold text-[#202B45]">
                      {quota.hard_cap_enabled ? "Enforced" : "Advisory Only"}
                    </dd>
                  </div>
                </dl>
              ) : null}

              {usageData.usage.by_agent.length > 0 ? (
                <div className="border-t border-[#E4E8F1] pt-3">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                    Usage by Agent (30 Days)
                  </p>
                  <ul className="mt-2 grid gap-2 text-xs sm:grid-cols-2">
                    {usageData.usage.by_agent.map((item) => (
                      <li
                        key={item.agent_key}
                        className="flex items-center justify-between rounded-xl border border-[#E4E8F1] px-3 py-2"
                      >
                        <span className="truncate font-medium text-[#202B45]">
                          {item.agent_key.replace(/_/g, " ")}
                        </span>
                        <span className="font-semibold text-[#4958C8] tabular-nums">
                          {item.requests} req
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>
          )
        ) : (
          <p className="mt-4 text-xs text-[#64748B]">
            Usage and quota figures are unavailable for the current session.
          </p>
        )}
      </section>

      {/* Right 5 cols: Circulars -> Knowledge Base Sync */}
      <section
        aria-labelledby="ai-knowledge-sync-heading"
        className="flex flex-col justify-between rounded-3xl border border-[#E4E8F1] bg-white p-6 shadow-xs lg:col-span-5"
      >
        <div>
          <p className="text-xs font-semibold uppercase tracking-widest text-[#4958C8]">
            Grounding Maintenance
          </p>
          <h2
            id="ai-knowledge-sync-heading"
            className="mt-1 flex items-center gap-2 text-lg font-bold text-[#202B45]"
          >
            <ShieldCheck className="h-4 w-4 text-[#16A085]" aria-hidden="true" />
            <span>Published Circulars Sync</span>
          </h2>
          <p className="mt-2 text-xs leading-relaxed text-[#64748B]">
            Synchronises live published school circulars into the verified AI knowledge base
            and archives expired or unpublished notices. Circulars are mapped to member
            audiences only — never public unauthenticated search.
          </p>

          {syncError ? (
            <div
              role="alert"
              className="mt-4 flex items-start gap-2 rounded-2xl border border-[#E56E70]/55 bg-[#FCE9E5] p-3.5 text-xs font-semibold text-[#B91C1C]"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{syncError}</span>
            </div>
          ) : null}

          {syncResult ? (
            <div
              role="status"
              className="mt-4 rounded-2xl border border-[#16A085]/45 bg-[#DDF3E9]/60 p-4 text-xs"
            >
              <p className="font-bold text-[#0F766E]">
                Knowledge Base Synchronised ({formatIstDateTime(syncResult.syncedAt)})
              </p>
              <dl className="mt-2.5 grid grid-cols-2 gap-2">
                <div className="rounded-xl bg-white px-3 py-2">
                  <dt className="text-[11px] text-[#64748B]">Created</dt>
                  <dd className="font-bold text-[#202B45] tabular-nums">
                    {syncResult.counts.created}
                  </dd>
                </div>
                <div className="rounded-xl bg-white px-3 py-2">
                  <dt className="text-[11px] text-[#64748B]">Updated</dt>
                  <dd className="font-bold text-[#202B45] tabular-nums">
                    {syncResult.counts.updated}
                  </dd>
                </div>
                <div className="rounded-xl bg-white px-3 py-2">
                  <dt className="text-[11px] text-[#64748B]">Archived</dt>
                  <dd className="font-bold text-[#202B45] tabular-nums">
                    {syncResult.counts.archived}
                  </dd>
                </div>
                <div className="rounded-xl bg-white px-3 py-2">
                  <dt className="text-[11px] text-[#64748B]">Unchanged</dt>
                  <dd className="font-bold text-[#202B45] tabular-nums">
                    {syncResult.counts.unchanged}
                  </dd>
                </div>
              </dl>
            </div>
          ) : null}
        </div>

        <div className="mt-6 border-t border-[#E4E8F1] pt-4">
          {canManage ? (
            <button
              type="button"
              onClick={handleSyncCirculars}
              disabled={syncing}
              className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-[#293B69] px-5 py-3 text-xs font-semibold text-white transition hover:bg-[#4958C8] disabled:opacity-60"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>
                {syncing
                  ? "Syncing Circulars..."
                  : "Sync Published Circulars to AI Knowledge Base"}
              </span>
            </button>
          ) : (
            <p className="text-xs text-[#64748B]">
              Knowledge sync requires Principal or School Office permissions.
            </p>
          )}
        </div>
      </section>
    </div>
  );
}
