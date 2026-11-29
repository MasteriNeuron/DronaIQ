"use client";

import { useEffect, useRef, useState } from "react";
import { AlertCircle, CheckCircle2, Clock, Send, Users, X } from "lucide-react";
import {
  buildEvaluatedPreflightChecks,
  CommsCompliancePreflight,
} from "./CommsCompliancePreflight";
import { CommsMessagePreview } from "./CommsMessagePreview";
import { CommsVariableMapper } from "./CommsVariableMapper";
import styles from "./CommsWorkspace.module.css";
import { renderTemplateBody } from "./format";
import type {
  CommsAudienceSummary,
  CommsChannel,
  CommsComplianceSummary,
  CommsDispatchPayload,
  CommsDispatchResult,
  CommsTemplateItem,
} from "./types";

export interface CommsDispatchDrawerProps {
  open: boolean;
  initialChannel: CommsChannel;
  initialTemplate: CommsTemplateItem | null;
  templates: readonly CommsTemplateItem[];
  audiences: readonly CommsAudienceSummary[];
  compliance: CommsComplianceSummary | null;
  canDispatch: boolean;
  onClose: () => void;
  onDispatchMessage?: (
    payload: CommsDispatchPayload
  ) => Promise<CommsDispatchResult>;
}

export function CommsDispatchDrawer(props: CommsDispatchDrawerProps) {
  if (!props.open) {
    return null;
  }
  const key = `${props.initialChannel}-${props.initialTemplate?.id ?? "none"}`;
  return <CommsDispatchDrawerInner key={key} {...props} />;
}

function CommsDispatchDrawerInner({
  initialChannel,
  initialTemplate,
  templates,
  audiences,
  compliance,
  canDispatch,
  onClose,
  onDispatchMessage,
}: CommsDispatchDrawerProps) {
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  const [channel, setChannel] = useState<CommsChannel>(
    initialTemplate?.channel ?? initialChannel
  );
  const compatibleTemplates = templates.filter(
    (t) => t.channel === channel && t.approvalStatus === "approved"
  );

  const [selectedTemplateId, setSelectedTemplateId] = useState<string>(
    initialTemplate && initialTemplate.approvalStatus === "approved"
      ? initialTemplate.id
      : (compatibleTemplates[0]?.id ?? "")
  );
  const [selectedAudienceId, setSelectedAudienceId] = useState<string>(
    audiences[0]?.id ?? ""
  );
  const [variableValues, setVariableValues] = useState<Record<string, string>>(
    {}
  );

  const [submitting, setSubmitting] = useState(false);
  const [dispatchResult, setDispatchResult] =
    useState<CommsDispatchResult | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);

  useEffect(() => {
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeRef.current?.focus();

    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      previousFocusRef.current?.focus();
    };
  }, [onClose]);

  const activeTemplate =
    compatibleTemplates.find((t) => t.id === selectedTemplateId) ??
    compatibleTemplates[0] ??
    null;

  const activeAudience =
    audiences.find((a) => a.id === selectedAudienceId) ?? audiences[0] ?? null;

  function handleChannelSwitch(nextChannel: CommsChannel) {
    setChannel(nextChannel);
    const nextList = templates.filter(
      (t) => t.channel === nextChannel && t.approvalStatus === "approved"
    );
    setSelectedTemplateId(nextList[0]?.id ?? "");
    setVariableValues({});
    setDispatchResult(null);
    setSubmitError(null);
  }

  const missingCount = activeTemplate
    ? renderTemplateBody(activeTemplate, variableValues).missingKeys.length
    : 0;

  const preflightEvaluation = activeTemplate
    ? buildEvaluatedPreflightChecks({
        template: activeTemplate,
        audience: activeAudience,
        missingVariablesCount: missingCount,
        compliance,
        canDispatch,
        hasDispatchHandler: Boolean(onDispatchMessage),
      })
    : {
        checks: [],
        isDispatchAllowed: false,
        blockReason: "Select an approved communication template.",
      };

  async function handleConfirmDispatch() {
    if (
      !activeTemplate ||
      !activeAudience ||
      !onDispatchMessage ||
      !preflightEvaluation.isDispatchAllowed ||
      submitting
    ) {
      return;
    }

    setSubmitting(true);
    setSubmitError(null);
    setDispatchResult(null);
    try {
      const result = await onDispatchMessage({
        channel: activeTemplate.channel,
        templateId: activeTemplate.id,
        audienceId: activeAudience.id,
        variables: variableValues,
      });
      setDispatchResult(result);
    } catch (err) {
      setSubmitError(
        err instanceof Error
          ? err.message
          : "Dispatch request failed. No broadcast was sent."
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="comms-drawer-title"
      className="fixed inset-0 z-50 flex justify-end bg-[#183A37]/50 backdrop-blur-xs"
    >
      <div
        className={`${styles.drawerSlide} flex h-full w-full max-w-4xl flex-col bg-white shadow-2xl`}
      >
        <header className="flex items-start justify-between gap-4 border-b border-[#E1EAE6] bg-white/85 px-6 py-4 backdrop-blur-xl">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-[#0F746C]">
              Governed Broadcast Composer
            </p>
            <h2
              id="comms-drawer-title"
              className="mt-1 text-lg font-bold text-[#202B45]"
            >
              Compose &amp; Review Institutional Dispatch
            </h2>
          </div>

          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="Close dispatch composer drawer"
            className="rounded-full border border-[#E1EAE6] bg-white p-2 text-[#202B45] transition hover:bg-[#E2F8EF]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </header>

        <div className="flex-1 space-y-6 overflow-y-auto px-6 py-5">
          {submitError ? (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-2xl border border-[#B91C1C]/35 bg-[#FCE9E5] p-4 text-xs font-semibold text-[#B91C1C]"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{submitError}</span>
            </div>
          ) : null}

          {dispatchResult ? (
            <div
              role="status"
              className={`flex items-start gap-2.5 rounded-2xl border p-4 text-xs font-semibold ${
                dispatchResult.outcome === "blocked" ||
                dispatchResult.outcome === "error"
                  ? "border-[#B91C1C]/35 bg-[#FCE9E5] text-[#B91C1C]"
                  : dispatchResult.outcome === "queued" ||
                      dispatchResult.outcome === "scheduled" ||
                      dispatchResult.outcome === "pending_approval"
                    ? "border-[#087F63]/35 bg-[#DDF3E9] text-[#087F63]"
                    : "border-[#E1EAE6] bg-[#F5F8F7] text-[#202B45]"
              }`}
            >
              {dispatchResult.outcome === "blocked" ||
              dispatchResult.outcome === "error" ? (
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              ) : dispatchResult.outcome === "pending_approval" ||
                dispatchResult.outcome === "scheduled" ? (
                <Clock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              ) : (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              )}
              <div>
                <p>
                  {dispatchResult.message?.trim() ||
                    (dispatchResult.outcome === "queued"
                      ? "Queued for provider dispatch."
                      : dispatchResult.outcome === "scheduled"
                        ? "Scheduled for delivery window."
                        : dispatchResult.outcome === "pending_approval"
                          ? "Awaiting approval."
                          : "Dispatch blocked.")}
                </p>
                {dispatchResult.providerRef || dispatchResult.dispatchId ? (
                  <p className="mt-1 font-mono text-[11px]">
                    Ref: {dispatchResult.providerRef ?? dispatchResult.dispatchId}
                  </p>
                ) : null}
              </div>
            </div>
          ) : null}

          {/* Steps 1-3 Row: Channel, Approved Template, Aggregate Audience */}
          <div className="grid gap-4 md:grid-cols-3">
            <div className="rounded-2xl border border-[#E1EAE6] bg-[#F5F8F7] p-4">
              <p className="text-[11px] font-bold uppercase tracking-wider text-[#0F746C]">
                Step 1 · Channel
              </p>
              <div className="mt-2.5 flex gap-2">
                <button
                  type="button"
                  onClick={() => handleChannelSwitch("sms")}
                  aria-pressed={channel === "sms"}
                  className={`flex-1 rounded-xl border px-3 py-2 text-xs font-semibold ${
                    channel === "sms"
                      ? "border-[#0F746C] bg-[#0F746C] text-white"
                      : "border-[#E1EAE6] bg-white text-[#202B45]"
                  }`}
                >
                  DLT SMS
                </button>
                <button
                  type="button"
                  onClick={() => handleChannelSwitch("whatsapp")}
                  aria-pressed={channel === "whatsapp"}
                  className={`flex-1 rounded-xl border px-3 py-2 text-xs font-semibold ${
                    channel === "whatsapp"
                      ? "border-[#00A99D] bg-[#00A99D] text-white"
                      : "border-[#E1EAE6] bg-white text-[#202B45]"
                  }`}
                >
                  WhatsApp
                </button>
              </div>
            </div>

            <div className="rounded-2xl border border-[#E1EAE6] bg-[#F5F8F7] p-4">
              <label
                htmlFor="comms-drawer-template"
                className="block text-[11px] font-bold uppercase tracking-wider text-[#0F746C]"
              >
                Step 2 · Approved Template
              </label>
              <select
                id="comms-drawer-template"
                value={activeTemplate?.id ?? ""}
                onChange={(e) => {
                  setSelectedTemplateId(e.target.value);
                  setVariableValues({});
                }}
                disabled={compatibleTemplates.length === 0}
                className="mt-2.5 w-full rounded-xl border border-[#E1EAE6] bg-white px-3 py-2 text-xs font-semibold text-[#202B45]"
              >
                {compatibleTemplates.length === 0 ? (
                  <option value="">No approved templates</option>
                ) : (
                  compatibleTemplates.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))
                )}
              </select>
            </div>

            <div className="rounded-2xl border border-[#E1EAE6] bg-[#F5F8F7] p-4">
              <label
                htmlFor="comms-drawer-audience"
                className="block text-[11px] font-bold uppercase tracking-wider text-[#0F746C]"
              >
                Step 3 · Audience
              </label>
              <select
                id="comms-drawer-audience"
                value={activeAudience?.id ?? ""}
                onChange={(e) => setSelectedAudienceId(e.target.value)}
                disabled={audiences.length === 0}
                className="mt-2.5 w-full rounded-xl border border-[#E1EAE6] bg-white px-3 py-2 text-xs font-semibold text-[#202B45]"
              >
                {audiences.length === 0 ? (
                  <option value="">No authorised audience</option>
                ) : (
                  audiences.map((aud) => (
                    <option key={aud.id} value={aud.id}>
                      {aud.label}
                      {typeof aud.eligibleCount === "number"
                        ? ` (${aud.eligibleCount} eligible)`
                        : ""}
                    </option>
                  ))
                )}
              </select>
            </div>
          </div>

          {/* Aggregate Audience & Consent Summary (zero unmasked phone numbers) */}
          {activeAudience ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E1EAE6] bg-white px-4 py-3 text-xs">
              <span className="flex items-center gap-2 font-bold text-[#202B45]">
                <Users className="h-4 w-4 text-[#0F746C]" aria-hidden="true" />
                <span>{activeAudience.label}</span>
              </span>
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-[#64748B] tabular-nums">
                {typeof activeAudience.totalCount === "number" ? (
                  <span>Total: {activeAudience.totalCount}</span>
                ) : null}
                {typeof activeAudience.eligibleCount === "number" ? (
                  <span className="font-semibold text-[#087F63]">
                    Eligible: {activeAudience.eligibleCount}
                  </span>
                ) : null}
                {typeof activeAudience.excludedCount === "number" &&
                activeAudience.excludedCount > 0 ? (
                  <span className="font-semibold text-[#B45309]">
                    Excluded: {activeAudience.excludedCount}
                  </span>
                ) : null}
                {typeof activeAudience.missingConsentCount === "number" &&
                activeAudience.missingConsentCount > 0 ? (
                  <span className="font-semibold text-[#B91C1C]">
                    Missing Consent: {activeAudience.missingConsentCount}
                  </span>
                ) : null}
              </div>
            </div>
          ) : null}

          {activeTemplate ? (
            <div className="grid gap-5 lg:grid-cols-12">
              <div className="space-y-4 lg:col-span-6">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#202B45]">
                  Step 4 · Map Variables
                </h3>
                <CommsVariableMapper
                  template={activeTemplate}
                  values={variableValues}
                  onChangeValue={(key, val) =>
                    setVariableValues((prev) => ({ ...prev, [key]: val }))
                  }
                />
              </div>

              <div className="space-y-4 lg:col-span-6">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#202B45]">
                  Step 5 · Live Rendered Preview
                </h3>
                <CommsMessagePreview
                  template={activeTemplate}
                  variableValues={variableValues}
                />
              </div>
            </div>
          ) : (
            <p className="rounded-2xl border border-[#E1EAE6] bg-[#F5F8F7] p-5 text-xs font-medium text-[#64748B]">
              No approved templates exist for this channel yet. Register or approve a
              template before composing.
            </p>
          )}

          {/* Step 6: Authoritative Preflight Checklist */}
          {activeTemplate ? (
            <CommsCompliancePreflight
              template={activeTemplate}
              audience={activeAudience}
              missingVariablesCount={missingCount}
              compliance={compliance}
              canDispatch={canDispatch}
              hasDispatchHandler={Boolean(onDispatchMessage)}
            />
          ) : null}
        </div>

        {/* Sticky Review & Dispatch Footer */}
        <footer className="flex flex-col gap-3 border-t border-[#E1EAE6] bg-[#F5F8F7] px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs text-[#64748B]">
            {!onDispatchMessage
              ? "Dispatch action is not wired in this view yet."
              : preflightEvaluation.isDispatchAllowed
                ? "Backend preflight & consent checks must confirm final recipients on submission."
                : preflightEvaluation.blockReason}
          </p>

          <button
            type="button"
            onClick={() => void handleConfirmDispatch()}
            disabled={
              !onDispatchMessage ||
              !preflightEvaluation.isDispatchAllowed ||
              submitting
            }
            className="inline-flex shrink-0 items-center justify-center gap-2 rounded-full bg-[#0F746C] px-6 py-2.5 text-xs font-semibold text-white shadow-sm transition hover:bg-[#183A37] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Send className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{submitting ? "Submitting..." : "Review & Dispatch"}</span>
          </button>
        </footer>
      </div>
    </div>
  );
}
