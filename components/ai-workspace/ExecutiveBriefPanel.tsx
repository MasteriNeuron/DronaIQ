"use client";

import { useState } from "react";
import { AlertTriangle, BookOpen, CheckCircle2, Info, Sparkles } from "lucide-react";
import { PortalApiError } from "@/lib/portal/api";
import { formatIstDateTime } from "@/lib/portal/format";
import styles from "./AIWorkspace.module.css";
import { generateExecutiveBrief } from "./api";
import type {
  AiActionProposal,
  AiCitation,
  AiLanguage,
  AiOrchestrationResult,
} from "./types";

export interface ExecutiveBriefPanelProps {
  language: AiLanguage;
  latestSavedBrief?: AiActionProposal | null;
  onBriefGenerated?: (result: AiOrchestrationResult) => void;
  onInspectProposal?: (proposal: AiActionProposal) => void;
  onUnauthorized?: () => void;
}

export function ExecutiveBriefPanel({
  language,
  latestSavedBrief = null,
  onBriefGenerated,
  onInspectProposal,
  onUnauthorized,
}: ExecutiveBriefPanelProps) {
  const [generating, setGenerating] = useState(false);
  const [liveBrief, setLiveBrief] = useState<AiOrchestrationResult | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  async function handleGenerate() {
    if (generating) return;
    setGenerating(true);
    setErrorMsg(null);
    try {
      const result = await generateExecutiveBrief({ language });
      setLiveBrief(result);
      onBriefGenerated?.(result);
    } catch (err) {
      if (err instanceof PortalApiError) {
        if (err.kind === "unauthorized") {
          onUnauthorized?.();
          return;
        }
        setErrorMsg(err.message);
      } else {
        setErrorMsg("Unable to generate the executive brief right now.");
      }
    } finally {
      setGenerating(false);
    }
  }

  const displayedProposal = liveBrief?.proposals[0] ?? latestSavedBrief;
  const displayedBody = liveBrief?.answer ?? displayedProposal?.body ?? null;
  const displayedCitations: readonly AiCitation[] =
    liveBrief?.citations ?? displayedProposal?.citations_json ?? [];
  const displayedTimestamp =
    liveBrief?.reported_at ?? displayedProposal?.created_at ?? null;

  return (
    <section
      aria-labelledby="ai-brief-heading"
      className={`${styles.aiAuroraHero} ${styles.cardEnter} rounded-3xl border border-[#293B69] p-6 text-white shadow-xl shadow-[#101B36]/20 sm:p-8`}
    >
      <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
        <div className="max-w-2xl">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#9278E8]/50 bg-[#9278E8]/20 px-3 py-1 text-xs font-semibold text-white">
              <Sparkles className="h-3.5 w-3.5 text-[#35BDD0]" aria-hidden="true" />
              <span>Principal Intelligence Brief</span>
            </span>
            {displayedProposal ? (
              <span className="inline-flex items-center gap-1 rounded-full border border-white/20 bg-white/10 px-3 py-1 text-xs font-semibold text-slate-200">
                <CheckCircle2 className="h-3.5 w-3.5 text-[#35BDD0]" aria-hidden="true" />
                <span>Saved Draft · {displayedProposal.status}</span>
              </span>
            ) : null}
          </div>

          <h2
            id="ai-brief-heading"
            className="mt-3 text-xl font-bold tracking-tight text-white sm:text-2xl"
          >
            Daily Institutional Executive Brief
          </h2>
          <p className="mt-1.5 text-sm leading-relaxed text-slate-200">
            Synthesises live attendance, fee collection, admissions funnel, exam publication,
            and operational signals directly from verified school services.
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={handleGenerate}
            disabled={generating}
            className="inline-flex items-center gap-2 rounded-full bg-[#5867D9] px-5 py-3 text-xs font-semibold text-white shadow-md shadow-[#101B36]/30 transition hover:bg-[#4958C8] disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#35BDD0]"
          >
            <Sparkles className="h-4 w-4" aria-hidden="true" />
            <span>
              {generating
                ? "Generating Executive Brief..."
                : "Generate Today's Executive Brief"}
            </span>
          </button>

          {displayedProposal && onInspectProposal ? (
            <button
              type="button"
              onClick={() => onInspectProposal(displayedProposal)}
              className="inline-flex items-center gap-1.5 rounded-full border border-white/25 bg-white/10 px-4 py-3 text-xs font-semibold text-white transition hover:bg-white/20"
            >
              Review in Proposals
            </button>
          ) : null}
        </div>
      </div>

      {errorMsg ? (
        <div
          role="alert"
          className="mt-5 flex items-start gap-2.5 rounded-2xl border border-[#E56E70]/60 bg-[#FCE9E5] p-4 text-xs font-semibold text-[#B91C1C]"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{errorMsg}</span>
        </div>
      ) : null}

      {/* Brief Content Card — Solid white interior for clean readability */}
      {displayedBody ? (
        <div className="mt-6 rounded-2xl border border-[#E4E8F1] bg-white p-5 text-[#202B45] shadow-sm sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E4E8F1] pb-3">
            <h3 className="text-sm font-bold text-[#202B45]">
              {displayedProposal?.title || "Executive Brief"}
            </h3>
            {displayedTimestamp ? (
              <span className="text-xs font-medium text-[#64748B]">
                Reported {formatIstDateTime(displayedTimestamp)}
              </span>
            ) : null}
          </div>

          <div className="mt-3.5 space-y-1.5 whitespace-pre-line text-sm leading-relaxed text-[#202B45]">
            {displayedBody}
          </div>

          {displayedCitations.length > 0 ? (
            <div className="mt-4 border-t border-[#E4E8F1] pt-3">
              <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#64748B]">
                <BookOpen className="h-3.5 w-3.5 text-[#4958C8]" aria-hidden="true" />
                <span>Supporting School Sources ({displayedCitations.length})</span>
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                {displayedCitations.map((cit, idx) => (
                  <span
                    key={`${cit.source_id}-${idx}`}
                    className="inline-flex items-center rounded-full border border-[#E4E8F1] bg-[#F3F5FB] px-3 py-1 text-[11px] font-semibold text-[#202B45]"
                    title={cit.excerpt}
                  >
                    {cit.title}
                  </span>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      ) : (
        <div className="mt-6 rounded-2xl border border-white/15 bg-white/5 p-5 text-xs text-slate-200">
          No executive brief has been generated in this session yet. Click{" "}
          <strong>Generate Today&apos;s Executive Brief</strong> to assemble verified live metrics
          into a reviewable draft.
        </div>
      )}

      {/* Mandatory human-review disclaimer */}
      <p className="mt-4 flex items-center gap-2 text-xs text-slate-300">
        <Info className="h-3.5 w-3.5 shrink-0 text-[#35BDD0]" aria-hidden="true" />
        <span>
          AI-generated management guidance requires human review before institutional use.
        </span>
      </p>
    </section>
  );
}
