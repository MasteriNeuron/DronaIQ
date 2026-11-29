"use client";

import { useEffect, useState, type FormEvent } from "react";
import { AlertCircle, Database, Search, Send } from "lucide-react";
import { PortalApiError } from "@/lib/portal/api";
import { formatIstDateTime } from "@/lib/portal/format";
import { fetchMisCatalogue, queryMis } from "./api";
import type { AiLanguage, MisMetricDef, MisQueryResponse } from "./types";

export interface NaturalLanguageMisBarProps {
  language: AiLanguage;
  onChangeLanguage: (lang: AiLanguage) => void;
  onUnauthorized?: () => void;
}

function formatScalar(v: unknown): string {
  if (v === null || v === undefined) return "—";
  if (typeof v === "boolean") return v ? "Yes" : "No";
  if (typeof v === "number") {
    return Number.isFinite(v) ? v.toLocaleString("en-IN") : "—";
  }
  return String(v);
}

export function NaturalLanguageMisBar({
  language,
  onChangeLanguage,
  onUnauthorized,
}: NaturalLanguageMisBarProps) {
  const [catalogue, setCatalogue] = useState<MisMetricDef[]>([]);
  const [catalogueLoading, setCatalogueLoading] = useState(true);

  const [question, setQuestion] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<MisQueryResponse | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      setCatalogueLoading(true);
      try {
        const res = await fetchMisCatalogue(controller.signal);
        setCatalogue(res.metrics ?? []);
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        if (err instanceof PortalApiError && err.kind === "unauthorized") {
          onUnauthorized?.();
        }
      } finally {
        setCatalogueLoading(false);
      }
    }
    void load();
    return () => controller.abort();
  }, [onUnauthorized]);

  async function runQuery(opts: { question?: string; metric?: string }) {
    if (submitting) return;
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const res = await queryMis({
        ...opts,
        language,
      });
      setResult(res);
    } catch (err) {
      if (err instanceof PortalApiError) {
        if (err.kind === "unauthorized") {
          onUnauthorized?.();
          return;
        }
        if (err.status === 422) {
          setErrorMsg(
            "That question does not match an approved MIS metric. Choose a suggested metric chip below or ask about attendance, fees, receivables, approvals, admissions, or exam results."
          );
        } else {
          setErrorMsg(err.message);
        }
      } else {
        setErrorMsg("Unable to evaluate this query right now.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  function handleFormSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const trimmed = question.trim();
    if (trimmed.length < 3) {
      setErrorMsg("Enter at least 3 characters or choose an approved metric below.");
      return;
    }
    void runQuery({ question: trimmed });
  }

  const structuredEntries =
    result &&
    typeof result.data === "object" &&
    result.data !== null &&
    !Array.isArray(result.data)
      ? Object.entries(result.data as Record<string, unknown>).filter(
          ([, v]) => typeof v !== "object" || v === null
        )
      : [];

  return (
    <section
      aria-labelledby="ai-mis-heading"
      className="rounded-3xl border border-[#E4E8F1] bg-white p-6 shadow-xs"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-widest text-[#4958C8]">
            Verified Natural-Language MIS
          </p>
          <h2
            id="ai-mis-heading"
            className="mt-1 text-xl font-bold tracking-tight text-[#202B45]"
          >
            Ask Your Institution Anything
          </h2>
          <p className="mt-0.5 text-xs text-[#64748B]">
            Every answer maps to the approved institutional metric catalogue — numbers come from
            verified school services, never unconstrained model output.
          </p>
        </div>

        {/* EN / हिन्दी Toggle */}
        <div
          role="group"
          aria-label="MIS response language"
          className="inline-flex shrink-0 self-start rounded-full border border-[#E4E8F1] bg-[#F3F5FB] p-1"
        >
          <button
            type="button"
            aria-pressed={language === "en"}
            onClick={() => onChangeLanguage("en")}
            className={`rounded-full px-3.5 py-1 text-xs font-semibold transition ${
              language === "en"
                ? "bg-[#4958C8] text-white shadow-xs"
                : "text-[#202B45] hover:bg-white/80"
            }`}
          >
            EN
          </button>
          <button
            type="button"
            aria-pressed={language === "hi"}
            onClick={() => onChangeLanguage("hi")}
            className={`rounded-full px-3.5 py-1 text-xs font-semibold transition ${
              language === "hi"
                ? "bg-[#4958C8] text-white shadow-xs"
                : "text-[#202B45] hover:bg-white/80"
            }`}
          >
            हिन्दी
          </button>
        </div>
      </div>

      {/* Query Bar */}
      <form onSubmit={handleFormSubmit} className="mt-4 flex flex-col gap-2.5 sm:flex-row">
        <div className="relative flex-1">
          <Search
            className="pointer-events-none absolute top-1/2 left-4 h-4 w-4 -translate-y-1/2 text-[#64748B]"
            aria-hidden="true"
          />
          <input
            type="text"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            maxLength={500}
            aria-label="Ask an institutional MIS question"
            placeholder={
              language === "hi"
                ? "उदाहरण: आज की उपस्थिति क्या है या बकाया शुल्क कितना है?"
                : "e.g. What is today's attendance, fee collection, or admissions funnel?"
            }
            className="w-full rounded-2xl border border-[#E4E8F1] bg-[#F3F5FB]/60 py-3 pr-4 pl-10 text-sm text-[#202B45] placeholder:text-slate-400 focus:border-[#4958C8] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#4958C8]/20"
          />
        </div>

        <button
          type="submit"
          disabled={submitting}
          className="inline-flex shrink-0 items-center justify-center gap-2 rounded-2xl bg-[#4958C8] px-5 py-3 text-xs font-semibold text-white transition hover:bg-[#5867D9] disabled:opacity-60"
        >
          <Send className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{submitting ? "Querying..." : "Query Metric"}</span>
        </button>
      </form>

      {/* Approved Metric Catalogue Chips */}
      <div className="mt-4">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
          Approved Metric Catalogue
        </p>
        {catalogueLoading ? (
          <div className="mt-2 flex flex-wrap gap-2">
            {[1, 2, 3, 4].map((i) => (
              <span
                key={i}
                className="h-7 w-28 animate-pulse rounded-full bg-[#EEF2F6]"
              />
            ))}
          </div>
        ) : catalogue.length === 0 ? (
          <p className="mt-1.5 text-xs text-[#64748B]">
            No approved MIS metrics available for your current role.
          </p>
        ) : (
          <div className="mt-2 flex flex-wrap gap-2">
            {catalogue.map((metric) => (
              <button
                key={metric.id}
                type="button"
                disabled={submitting}
                onClick={() => {
                  setQuestion(metric.title);
                  void runQuery({ metric: metric.id });
                }}
                title={metric.description}
                className="inline-flex items-center gap-1.5 rounded-full border border-[#E4E8F1] bg-[#F3F5FB] px-3 py-1.5 text-xs font-semibold text-[#202B45] transition hover:border-[#4958C8] hover:bg-white hover:text-[#4958C8] disabled:opacity-60"
              >
                <span>{metric.title}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Honest Unsupported / Error Banner */}
      {errorMsg ? (
        <div
          role="alert"
          className="mt-5 flex items-start gap-2.5 rounded-2xl border border-[#E6A23C]/55 bg-[#FFF2DA] p-4 text-xs font-semibold text-[#9A5B04]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{errorMsg}</span>
        </div>
      ) : null}

      {/* Structured Answer Result */}
      {result ? (
        <div className="mt-5 rounded-2xl border border-[#E4E8F1] bg-[#F3F5FB]/65 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E4E8F1] pb-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#DDF3E9] px-2.5 py-0.5 text-[11px] font-semibold text-[#0F766E]">
                <Database className="h-3 w-3" aria-hidden="true" />
                <span>{result.title}</span>
              </span>
              <span className="text-[11px] font-medium text-[#64748B]">
                Source: <code className="text-[#202B45]">{result.source}</code>
              </span>
            </div>
            <span className="text-xs font-medium text-[#64748B]">
              As of {formatIstDateTime(result.reported_at)}
            </span>
          </div>

          <p className="mt-3 text-sm font-medium leading-relaxed text-[#202B45]">
            {result.answer}
          </p>

          {structuredEntries.length > 0 ? (
            <dl className="mt-4 grid gap-2.5 sm:grid-cols-3 lg:grid-cols-4">
              {structuredEntries.map(([key, value]) => (
                <div
                  key={key}
                  className="rounded-xl border border-[#E4E8F1] bg-white px-3.5 py-2.5"
                >
                  <dt className="text-[11px] font-medium text-[#64748B]">
                    {key.replace(/_/g, " ")}
                  </dt>
                  <dd className="mt-0.5 text-sm font-bold text-[#202B45] tabular-nums">
                    {formatScalar(value)}
                  </dd>
                </div>
              ))}
            </dl>
          ) : null}

          {result.citations.length > 0 ? (
            <div className="mt-3 flex flex-wrap gap-2 text-[11px] text-[#64748B]">
              {result.citations.map((cit, i) => (
                <span
                  key={`${cit.source_id}-${i}`}
                  className="rounded-full border border-[#E4E8F1] bg-white px-2.5 py-0.5 font-medium text-[#202B45]"
                >
                  {cit.title}
                </span>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
