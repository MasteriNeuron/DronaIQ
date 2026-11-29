"use client";

import { useEffect, useRef } from "react";
import { Archive, Pencil, ShieldCheck, X } from "lucide-react";
import { formatIstDate, formatIstDateTime } from "@/lib/portal/format";
import { KnowledgeAudienceBadge, KnowledgeStatusBadge } from "./KnowledgeAudienceBadge";
import { AUDIENCE_META, CATEGORY_LABELS, type SchoolKnowledgeDoc } from "./types";

export interface KnowledgeDetailDrawerProps {
  doc: SchoolKnowledgeDoc | null;
  schoolName?: string | null;
  todayYmd: string;
  canManage: boolean;
  onClose: () => void;
  onEdit: (doc: SchoolKnowledgeDoc) => void;
  onArchive: (doc: SchoolKnowledgeDoc) => Promise<void>;
}

/**
 * Accessible slide-over inspector showing full content, metadata, and AI visibility governance.
 */
export function KnowledgeDetailDrawer({
  doc,
  schoolName,
  todayYmd,
  canManage,
  onClose,
  onEdit,
  onArchive,
}: KnowledgeDetailDrawerProps) {
  const closeBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!doc) return;
    const prevFocus = document.activeElement as HTMLElement | null;
    closeBtnRef.current?.focus();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      prevFocus?.focus?.();
    };
  }, [doc, onClose]);

  if (!doc) return null;

  const schoolAiName = schoolName?.trim() ? `${schoolName.trim()} AI` : "School AI Assistant";
  const audiencePolicyText = AUDIENCE_META[doc.audience].governanceDetail(schoolAiName);

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-label={`Inspect ${doc.title}`}
    >
      <button
        type="button"
        aria-label="Close document inspector"
        onClick={onClose}
        className="fixed inset-0 bg-[#202B45]/45 backdrop-blur-xs transition-opacity duration-200 motion-reduce:transition-none"
      />

      <aside className="relative z-10 flex h-full w-full max-w-2xl flex-col bg-white shadow-2xl">
        {/* Glass Drawer Header */}
        <header className="flex shrink-0 items-start justify-between gap-3 border-b border-[#E6E8F2] bg-white/85 px-6 py-4 backdrop-blur-xl">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <KnowledgeAudienceBadge audience={doc.audience} />
              <KnowledgeStatusBadge
                status={doc.status}
                expiresOn={doc.expires_on}
                todayYmd={todayYmd}
              />
            </div>
            <h2 className="mt-2 font-sans text-lg font-bold text-[#202B45]">{doc.title}</h2>
            {doc.title_hi?.trim() ? (
              <p className="mt-0.5 text-sm text-[#68738A]">{doc.title_hi.trim()}</p>
            ) : null}
          </div>

          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            aria-label="Close inspector"
            className="rounded-xl border border-[#E6E8F2] p-2 text-[#68738A] hover:bg-[#F5F6FC] hover:text-[#202B45]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </header>

        {/* Scrollable Document Body */}
        <div className="flex-1 space-y-5 overflow-y-auto bg-[#F5F6FC] p-6">
          {/* Governance Callout */}
          <section className="rounded-2xl border border-[#5867D9]/25 bg-[#EDEBFF]/75 p-4">
            <div className="flex items-start gap-3">
              <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-[#4958C8]" aria-hidden="true" />
              <div>
                <h3 className="font-sans text-xs font-bold tracking-wide text-[#202B45] uppercase">
                  Who can ask {schoolAiName} about this document?
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-[#202B45]">
                  {audiencePolicyText}
                </p>
              </div>
            </div>
          </section>

          {/* Verified Metadata Grid */}
          <section className="rounded-2xl border border-[#E6E8F2] bg-white p-4">
            <dl className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
              <div>
                <dt className="font-medium text-[#68738A]">Category</dt>
                <dd className="mt-0.5 font-semibold text-[#202B45]">
                  {CATEGORY_LABELS[doc.category] ?? doc.category}
                </dd>
              </div>
              <div>
                <dt className="font-medium text-[#68738A]">Expiry Date (IST)</dt>
                <dd className="mt-0.5 font-semibold text-[#202B45] tabular-nums">
                  {doc.expires_on ? formatIstDate(doc.expires_on) : "No expiry date"}
                </dd>
              </div>
              <div>
                <dt className="font-medium text-[#68738A]">Created At</dt>
                <dd className="mt-0.5 font-semibold text-[#202B45] tabular-nums">
                  {formatIstDateTime(doc.created_at)}
                </dd>
              </div>
              <div>
                <dt className="font-medium text-[#68738A]">Last Updated</dt>
                <dd className="mt-0.5 font-semibold text-[#202B45] tabular-nums">
                  {formatIstDateTime(doc.updated_at)}
                </dd>
              </div>
              {doc.source_storage_key ? (
                <div className="sm:col-span-2">
                  <dt className="font-medium text-[#68738A]">Source Storage Key</dt>
                  <dd className="mt-0.5 break-all font-mono text-[11px] text-[#202B45]">
                    {doc.source_storage_key}
                  </dd>
                </div>
              ) : null}
              <div className="sm:col-span-2">
                <dt className="font-medium text-[#68738A]">Content Integrity (SHA-256)</dt>
                <dd className="mt-0.5 break-all font-mono text-[11px] text-[#68738A]">
                  {doc.content_sha256}
                </dd>
              </div>
            </dl>
          </section>

          {/* Full Solid-White Document Content */}
          <section className="rounded-2xl border border-[#E6E8F2] bg-white p-5">
            <div className="mb-3 flex items-center justify-between border-b border-[#E6E8F2] pb-2">
              <h3 className="text-xs font-bold tracking-wider text-[#68738A] uppercase">
                Document Content
              </h3>
              <span className="text-[11px] text-[#68738A] tabular-nums">
                {doc.raw_content.length.toLocaleString("en-IN")} characters
              </span>
            </div>
            <div className="whitespace-pre-wrap break-words text-sm leading-relaxed text-[#202B45]">
              {doc.raw_content}
            </div>
          </section>
        </div>

        {/* Footer Actions */}
        {canManage ? (
          <footer className="flex shrink-0 flex-wrap items-center justify-end gap-2.5 border-t border-[#E6E8F2] bg-white px-6 py-3.5">
            {doc.status === "active" ? (
              <button
                type="button"
                onClick={() => void onArchive(doc)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#F18B78]/45 px-3.5 py-2 text-xs font-semibold text-[#9A3412] hover:bg-[#FCE9E5]/60"
              >
                <Archive className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Archive Document</span>
              </button>
            ) : null}

            <button
              type="button"
              onClick={() => onEdit(doc)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#4958C8] px-4 py-2 text-xs font-semibold text-white hover:bg-[#5867D9]"
            >
              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Edit Document</span>
            </button>
          </footer>
        ) : null}
      </aside>
    </div>
  );
}
