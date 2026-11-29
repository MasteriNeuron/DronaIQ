"use client";

import { useEffect, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, Info, SlidersHorizontal, X } from "lucide-react";
import { PortalApiError } from "@/lib/portal/api";
import { fetchOpsRules, updateOpsRule } from "./api";
import styles from "./OpsIntelligence.module.css";
import type { EffectiveOpsRule } from "./types";

export interface OpsRulesDrawerProps {
  open: boolean;
  canManage?: boolean;
  onClose: () => void;
  onRuleSaved?: () => void;
}

interface RuleDraft {
  enabled: boolean;
  evaluation_window_days: number;
  threshold: Record<string, unknown>;
}

export function OpsRulesDrawer({
  open,
  canManage = true,
  onClose,
  onRuleSaved,
}: OpsRulesDrawerProps) {
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  const [rulesetVersion, setRulesetVersion] = useState<string>("");
  const [rules, setRules] = useState<EffectiveOpsRule[]>([]);
  const [editingRuleId, setEditingRuleId] = useState<string | null>(null);
  const [draft, setDraft] = useState<RuleDraft | null>(null);

  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeButtonRef.current?.focus();

    const controller = new AbortController();
    async function load() {
      setLoading(true);
      setErrorMsg(null);
      setSavedNotice(null);
      try {
        const res = await fetchOpsRules(controller.signal);
        setRulesetVersion(res.ruleset_version);
        setRules(res.rules);
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setErrorMsg(
          err instanceof PortalApiError ? err.message : "Unable to load rules."
        );
      } finally {
        setLoading(false);
      }
    }
    void load();

    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      controller.abort();
      window.removeEventListener("keydown", handleKeyDown);
      previousFocusRef.current?.focus();
    };
  }, [open, onClose]);

  if (!open) {
    return null;
  }

  function startEdit(rule: EffectiveOpsRule) {
    setErrorMsg(null);
    setSavedNotice(null);
    setEditingRuleId(rule.rule_id);
    setDraft({
      enabled: rule.enabled,
      evaluation_window_days: rule.window_days,
      threshold: structuredClone(rule.threshold),
    });
  }

  function updateFlatThreshold(key: string, value: unknown) {
    setDraft((prev) =>
      prev
        ? { ...prev, threshold: { ...prev.threshold, [key]: value } }
        : prev
    );
  }

  function updateNestedThreshold(parentKey: string, subKey: string, value: number) {
    setDraft((prev) => {
      if (!prev) return prev;
      const existing =
        typeof prev.threshold[parentKey] === "object" &&
        prev.threshold[parentKey] !== null
          ? (prev.threshold[parentKey] as Record<string, unknown>)
          : {};
      return {
        ...prev,
        threshold: {
          ...prev.threshold,
          [parentKey]: { ...existing, [subKey]: value },
        },
      };
    });
  }

  async function saveEdit(rule: EffectiveOpsRule) {
    if (!draft || saving || !canManage) return;
    setSaving(true);
    setErrorMsg(null);
    setSavedNotice(null);
    try {
      await updateOpsRule(rule.rule_id, {
        enabled: draft.enabled,
        evaluation_window_days: draft.evaluation_window_days,
        threshold_json: draft.threshold,
      });
      const refreshed = await fetchOpsRules();
      setRulesetVersion(refreshed.ruleset_version);
      setRules(refreshed.rules);
      setEditingRuleId(null);
      setDraft(null);
      setSavedNotice(
        `Saved updated configuration for ${rule.rule_id}. Future campus scans will apply this version.`
      );
      onRuleSaved?.();
    } catch (err) {
      setErrorMsg(
        err instanceof PortalApiError
          ? err.message
          : "Unable to save rule configuration."
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-[#101B36]/50 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ops-rules-drawer-title"
    >
      <div
        className={`${styles.drawerPanelEnter} flex h-full w-full max-w-2xl flex-col bg-white shadow-2xl`}
      >
        <header className="flex items-start justify-between gap-4 border-b border-[#E4E8F1] bg-white/85 px-6 py-4 backdrop-blur-xl">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-[#4958C8]">
              Deterministic Rulebook {rulesetVersion ? `· ${rulesetVersion}` : ""}
            </p>
            <h2
              id="ops-rules-drawer-title"
              className="mt-1 flex items-center gap-2 text-lg font-bold text-[#202B45]"
            >
              <SlidersHorizontal className="h-4 w-4 text-[#4958C8]" aria-hidden="true" />
              <span>School Operational Rules</span>
            </h2>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label="Close operational rules drawer"
            className="rounded-full border border-[#E4E8F1] bg-white p-2 text-[#202B45] transition hover:bg-[#F3F5FB] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4958C8]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </header>

        <div className="flex-1 space-y-4 overflow-y-auto px-6 py-5">
          <div className="flex items-start gap-2.5 rounded-2xl border border-[#35BDD0]/45 bg-[#E7F6FC] p-3.5 text-xs text-[#0E7490]">
            <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <p>
              Saving a rule creates a new version for <strong>future scans</strong>. Historical
              snapshots and previously raised alerts keep the rule version they were judged by.
            </p>
          </div>

          {savedNotice ? (
            <div
              role="status"
              className="flex items-start gap-2.5 rounded-2xl border border-[#16A085]/45 bg-[#DDF3E9] p-3.5 text-xs font-semibold text-[#0F766E]"
            >
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{savedNotice}</span>
            </div>
          ) : null}

          {errorMsg ? (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-2xl border border-[#E56E70]/55 bg-[#FCE9E5] p-3.5 text-xs font-semibold text-[#B91C1C]"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{errorMsg}</span>
            </div>
          ) : null}

          {loading ? (
            <div className="space-y-3" aria-busy="true">
              {[1, 2, 3, 4].map((idx) => (
                <div
                  key={idx}
                  className="h-24 animate-pulse rounded-2xl border border-[#E4E8F1] bg-[#F3F5FB]"
                />
              ))}
            </div>
          ) : (
            <ul className="space-y-3">
              {rules.map((rule) => {
                const isEditing = editingRuleId === rule.rule_id && draft !== null;
                const thresholdEntries = Object.entries(
                  isEditing ? draft.threshold : rule.threshold
                );

                return (
                  <li
                    key={rule.rule_id}
                    className="rounded-2xl border border-[#E4E8F1] bg-white p-4 shadow-xs"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold">
                          <span className="rounded-full bg-[#F3F5FB] px-2.5 py-0.5 uppercase tracking-wide text-[#293B69]">
                            {rule.domain.replace("_", " ")}
                          </span>
                          <span className="font-mono text-[#64748B]">
                            {rule.rule_id} · v{rule.version}
                          </span>
                          <span
                            className={`rounded-full px-2.5 py-0.5 ${
                              rule.enabled
                                ? "bg-[#DDF3E9] text-[#0F766E]"
                                : "bg-[#EEF2F6] text-[#475569]"
                            }`}
                          >
                            {rule.enabled ? "Enabled" : "Disabled"}
                          </span>
                        </div>
                        <h3 className="mt-2 text-sm font-bold text-[#202B45]">
                          {rule.title}
                        </h3>
                      </div>

                      {canManage && !isEditing ? (
                        <button
                          type="button"
                          onClick={() => startEdit(rule)}
                          className="rounded-full border border-[#E4E8F1] bg-[#F3F5FB] px-3.5 py-1.5 text-xs font-semibold text-[#202B45] transition hover:border-[#4958C8] hover:text-[#4958C8]"
                        >
                          Configure
                        </button>
                      ) : null}
                    </div>

                    {isEditing ? (
                      <div className="mt-4 space-y-3 rounded-xl border border-[#E4E8F1] bg-[#F3F5FB]/60 p-4 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-4">
                          <label className="inline-flex items-center gap-2 font-semibold text-[#202B45]">
                            <input
                              type="checkbox"
                              checked={draft.enabled}
                              onChange={(e) =>
                                setDraft((prev) =>
                                  prev ? { ...prev, enabled: e.target.checked } : prev
                                )
                              }
                              className="h-4 w-4 rounded border-[#E4E8F1] text-[#4958C8]"
                            />
                            <span>Rule Enabled</span>
                          </label>

                          <label className="flex items-center gap-2 font-semibold text-[#202B45]">
                            <span>Window (days)</span>
                            <input
                              type="number"
                              min={1}
                              max={365}
                              value={draft.evaluation_window_days}
                              onChange={(e) =>
                                setDraft((prev) =>
                                  prev
                                    ? {
                                        ...prev,
                                        evaluation_window_days: Math.max(
                                          1,
                                          Math.min(365, Number(e.target.value) || 1)
                                        ),
                                      }
                                    : prev
                                )
                              }
                              className="w-20 rounded-lg border border-[#E4E8F1] bg-white px-2.5 py-1 text-xs font-semibold text-[#202B45] tabular-nums"
                            />
                          </label>
                        </div>

                        {thresholdEntries.length > 0 ? (
                          <div className="grid gap-3 border-t border-[#E4E8F1] pt-3 sm:grid-cols-2">
                            {thresholdEntries.map(([key, val]) => {
                              if (typeof val === "object" && val !== null) {
                                return (
                                  <div
                                    key={key}
                                    className="rounded-xl border border-[#E4E8F1] bg-white p-3 sm:col-span-2"
                                  >
                                    <p className="font-semibold text-[#202B45]">
                                      {key.replace(/_/g, " ")} (days)
                                    </p>
                                    <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
                                      {Object.entries(val as Record<string, unknown>).map(
                                        ([subKey, subVal]) => (
                                          <label
                                            key={subKey}
                                            className="flex flex-col gap-1 text-[11px] font-medium text-[#64748B]"
                                          >
                                            <span>{subKey}</span>
                                            <input
                                              type="number"
                                              min={0}
                                              max={3650}
                                              value={Number(subVal ?? 0)}
                                              onChange={(e) =>
                                                updateNestedThreshold(
                                                  key,
                                                  subKey,
                                                  Number(e.target.value) || 0
                                                )
                                              }
                                              className="rounded-lg border border-[#E4E8F1] bg-white px-2 py-1 text-xs font-semibold text-[#202B45] tabular-nums"
                                            />
                                          </label>
                                        )
                                      )}
                                    </div>
                                  </div>
                                );
                              }

                              if (typeof val === "number") {
                                return (
                                  <label
                                    key={key}
                                    className="flex flex-col gap-1 font-medium text-[#64748B]"
                                  >
                                    <span>{key.replace(/_/g, " ")}</span>
                                    <input
                                      type="number"
                                      step="any"
                                      value={val}
                                      onChange={(e) =>
                                        updateFlatThreshold(
                                          key,
                                          Number(e.target.value)
                                        )
                                      }
                                      className="rounded-lg border border-[#E4E8F1] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#202B45] tabular-nums"
                                    />
                                  </label>
                                );
                              }

                              return (
                                <label
                                  key={key}
                                  className="flex flex-col gap-1 font-medium text-[#64748B]"
                                >
                                  <span>{key.replace(/_/g, " ")}</span>
                                  <input
                                    type="text"
                                    value={String(val ?? "")}
                                    onChange={(e) =>
                                      updateFlatThreshold(key, e.target.value)
                                    }
                                    className="rounded-lg border border-[#E4E8F1] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#202B45]"
                                  />
                                </label>
                              );
                            })}
                          </div>
                        ) : null}

                        <div className="flex items-center gap-2 pt-2">
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => saveEdit(rule)}
                            className="rounded-full bg-[#4958C8] px-4 py-1.5 text-xs font-semibold text-white transition hover:bg-[#5867D9] disabled:opacity-60"
                          >
                            {saving ? "Saving..." : "Save Rule Version"}
                          </button>
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => {
                              setEditingRuleId(null);
                              setDraft(null);
                            }}
                            className="rounded-full border border-[#E4E8F1] bg-white px-4 py-1.5 text-xs font-semibold text-[#202B45]"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#64748B]">
                        <span>
                          Evaluation window:{" "}
                          <strong className="text-[#202B45] tabular-nums">
                            {rule.window_days}d
                          </strong>
                        </span>
                        {thresholdEntries.length > 0 ? (
                          <span>
                            Thresholds:{" "}
                            <strong className="text-[#202B45]">
                              {thresholdEntries
                                .map(([k, v]) =>
                                  typeof v === "object"
                                    ? `${k}: configured`
                                    : `${k}=${String(v)}`
                                )
                                .join(" · ")}
                            </strong>
                          </span>
                        ) : (
                          <span>Fixed rule condition</span>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
