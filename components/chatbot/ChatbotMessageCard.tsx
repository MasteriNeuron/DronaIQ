"use client";

import { useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  BookOpenText,
  Check,
  CheckCircle2,
  Copy,
  FileQuestion,
  Lock,
  ShieldAlert,
  ThumbsDown,
  ThumbsUp,
  UserCog,
} from "lucide-react";
import { formatIstDateTime } from "@/lib/portal/format";
import { formatCitationSourceType } from "./api";
import type { ChatbotAnswerState, ChatbotLanguage, ChatbotThreadMessage } from "./types";

export interface ChatbotMessageCardProps {
  message: ChatbotThreadMessage;
  language: ChatbotLanguage;
  onFeedback: (messageId: string, feedback: "helpful" | "not_helpful") => void;
}

const STATE_META: Record<
  ChatbotAnswerState,
  {
    labelEn: string;
    labelHi: string;
    containerCls: string;
    badgeCls: string;
  }
> = {
  verified_cited: {
    labelEn: "Verified from school records",
    labelHi: "विद्यालय अभिलेखों से सत्यापित",
    containerCls: "border-[#D8E3FB] bg-[#F1F5FC]",
    badgeCls: "bg-emerald-50 text-[#18866B] border-emerald-200",
  },
  school_docs: {
    labelEn: "Based on school documents",
    labelHi: "विद्यालय दस्तावेज़ों पर आधारित",
    containerCls: "border-[#D8E3FB] bg-[#F1F5FC]",
    badgeCls: "bg-[#E7F6FC] text-[#1648C7] border-[#42BDE8]/40",
  },
  unavailable: {
    labelEn: "Not found in school records",
    labelHi: "विद्यालय अभिलेख में उपलब्ध नहीं",
    containerCls: "border-[#E4E8F1] bg-[#F5F6FA]",
    badgeCls: "bg-white text-[#64748B] border-[#E4E8F1]",
  },
  human_admin_needed: {
    labelEn: "Requires human school administrator",
    labelHi: "विद्यालय प्रशासन से सहायता आवश्यक",
    containerCls: "border-[#F59A3A]/50 bg-[#FFF8F1]",
    badgeCls: "bg-[#FFF3E8] text-[#92600A] border-[#F59A3A]/50",
  },
  permission_denied: {
    labelEn: "Access restricted",
    labelHi: "पहुँच प्रतिबंधित",
    containerCls: "border-red-200 bg-red-50/70",
    badgeCls: "bg-white text-[#D34F5B] border-red-200",
  },
};

function StateIcon({ state }: { state: ChatbotAnswerState }) {
  switch (state) {
    case "verified_cited":
      return <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
    case "school_docs":
      return <BookOpenText className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
    case "unavailable":
      return <FileQuestion className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
    case "human_admin_needed":
      return <UserCog className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
    case "permission_denied":
      return <ShieldAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
  }
}

export function ChatbotMessageCard({
  message,
  language,
  onFeedback,
}: ChatbotMessageCardProps) {
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");

  if (message.role === "user") {
    return (
      <div className="flex justify-end">
        <div className="max-w-[85%] rounded-[18px] rounded-br-md bg-[#2563D9] px-4 py-2.5 text-sm leading-relaxed text-white shadow-xs">
          <p className="whitespace-pre-wrap break-words">{message.content}</p>
          <p className="mt-1 text-right text-[10px] text-[#D8E3FB]">
            {formatIstDateTime(message.createdAtIso)}
          </p>
        </div>
      </div>
    );
  }

  const answerState = message.answerState ?? "verified_cited";
  const meta = STATE_META[answerState];
  const citations = message.citations ?? [];

  const handleCopy = async () => {
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(message.content);
        setCopyState("copied");
        setTimeout(() => setCopyState("idle"), 2000);
        return;
      }
      setCopyState("failed");
    } catch {
      setCopyState("failed");
    }
  };

  return (
    <div className="flex justify-start">
      <article
        className={`w-full max-w-[92%] rounded-[18px] rounded-bl-md border p-3.5 text-[#17243D] shadow-xs ${meta.containerCls}`}
      >
        {/* Honest status indicator */}
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${meta.badgeCls}`}
          >
            <StateIcon state={answerState} />
            <span>{language === "hi" ? meta.labelHi : meta.labelEn}</span>
          </span>

          <span className="text-[10px] text-[#64748B]">
            {formatIstDateTime(message.createdAtIso)}
          </span>
        </div>

        {/* Answer body */}
        <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-[#17243D]">
          {message.content}
        </p>

        {/* Human admin escalation guidance */}
        {answerState === "human_admin_needed" ? (
          <div className="mt-2.5 flex items-start gap-2 rounded-xl border border-[#F59A3A]/40 bg-white px-3 py-2 text-xs text-[#92600A]">
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#F59A3A]" aria-hidden="true" />
            <span>
              {language === "hi"
                ? "इस अनुरोध के लिए कृपया विद्यालय कार्यालय या अधिकृत प्रशासक से संपर्क करें।"
                : "Please contact the school office or an authorised administrator to complete this request."}
            </span>
          </div>
        ) : null}

        {/* Permission-denied sign-in prompt (only points to verified /login route) */}
        {answerState === "permission_denied" && message.errorStatus === 401 ? (
          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-red-200 bg-white px-3 py-2 text-xs">
            <span className="inline-flex items-center gap-1.5 font-medium text-[#17243D]">
              <Lock className="h-3.5 w-3.5 text-[#D34F5B]" aria-hidden="true" />
              <span>Your session has expired. Sign in to continue.</span>
            </span>
            <Link
              href="/login"
              className="rounded-lg bg-[#1648C7] px-3 py-1 text-xs font-semibold text-white hover:bg-[#2563D9]"
            >
              Sign in
            </Link>
          </div>
        ) : null}

        {/* Verified citations */}
        {citations.length > 0 ? (
          <div className="mt-3 border-t border-[#D8E3FB]/70 pt-2.5">
            <p className="mb-1.5 text-[10px] font-bold tracking-wider text-[#64748B] uppercase">
              Sources ({citations.length})
            </p>
            <div className="space-y-1.5">
              {citations.map((cit, idx) => (
                <div
                  key={`${cit.source_type}-${cit.source_id}-${idx}`}
                  className="rounded-xl border border-[#42BDE8]/35 bg-[#E7F6FC] px-2.5 py-2 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <span className="font-semibold text-[#17243D]">{cit.title}</span>
                    <span className="rounded-md bg-white/80 px-1.5 py-0.5 text-[10px] font-medium text-[#1648C7]">
                      {formatCitationSourceType(cit.source_type)}
                    </span>
                  </div>
                  {cit.excerpt ? (
                    <p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-[#17243D]/80">
                      {cit.excerpt}
                    </p>
                  ) : null}
                </div>
              ))}
            </div>
          </div>
        ) : null}

        {/* Copy and honest session feedback */}
        {answerState !== "permission_denied" ? (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#D8E3FB]/60 pt-2">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => void handleCopy()}
                className="inline-flex items-center gap-1 rounded-lg border border-[#E4E8F1] bg-white px-2 py-1 text-[11px] font-medium text-[#64748B] transition hover:border-[#2563D9] hover:text-[#1648C7]"
              >
                {copyState === "copied" ? (
                  <>
                    <Check className="h-3 w-3 text-[#18866B]" aria-hidden="true" />
                    <span className="text-[#18866B]">Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3 w-3" aria-hidden="true" />
                    <span>{copyState === "failed" ? "Copy unavailable" : "Copy"}</span>
                  </>
                )}
              </button>
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => onFeedback(message.id, "helpful")}
                aria-pressed={message.feedback === "helpful"}
                aria-label="Mark answer helpful"
                className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-medium transition ${
                  message.feedback === "helpful"
                    ? "border-[#18866B] bg-emerald-50 text-[#18866B]"
                    : "border-[#E4E8F1] bg-white text-[#64748B] hover:border-[#2563D9] hover:text-[#1648C7]"
                }`}
              >
                <ThumbsUp className="h-3 w-3" aria-hidden="true" />
                <span>Helpful</span>
              </button>
              <button
                type="button"
                onClick={() => onFeedback(message.id, "not_helpful")}
                aria-pressed={message.feedback === "not_helpful"}
                aria-label="Mark answer not helpful"
                className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-medium transition ${
                  message.feedback === "not_helpful"
                    ? "border-[#F59A3A] bg-[#FFF3E8] text-[#92600A]"
                    : "border-[#E4E8F1] bg-white text-[#64748B] hover:border-[#F59A3A] hover:text-[#92600A]"
                }`}
              >
                <ThumbsDown className="h-3 w-3" aria-hidden="true" />
                <span>Not helpful</span>
              </button>
            </div>
          </div>
        ) : null}
      </article>
    </div>
  );
}
