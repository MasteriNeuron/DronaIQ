"use client";

import { useState } from "react";
import { Archive, Eye, FileText, Pencil, RotateCcw } from "lucide-react";
import { formatIstDate, formatIstDateTime } from "@/lib/portal/format";
import { KnowledgeAudienceBadge, KnowledgeStatusBadge } from "./KnowledgeAudienceBadge";
import { CATEGORY_LABELS, type SchoolKnowledgeDoc } from "./types";

export interface KnowledgeDocumentListProps {
  docs: readonly SchoolKnowledgeDoc[];
  todayYmd: string;
  canManage: boolean;
  busyDocId: string | null;
  onInspect: (doc: SchoolKnowledgeDoc) => void;
  onEdit: (doc: SchoolKnowledgeDoc) => void;
  onArchive: (doc: SchoolKnowledgeDoc) => Promise<void>;
  onRestore: (doc: SchoolKnowledgeDoc) => Promise<void>;
}

/**
 * Solid white document library rendering spacious desktop rows and stacked mobile/tablet cards.
 */
export function KnowledgeDocumentList({
  docs,
  todayYmd,
  canManage,
  busyDocId,
  onInspect,
  onEdit,
  onArchive,
  onRestore,
}: KnowledgeDocumentListProps) {
  const [confirmArchiveId, setConfirmArchiveId] = useState<string | null>(null);

  return (
    <section
      aria-label="Knowledge documents"
      className="overflow-hidden rounded-2xl border border-[#E6E8F2] bg-white shadow-xs"
    >
      <div className="divide-y divide-[#E6E8F2]">
        {docs.map((doc) => {
          const isBusy = busyDocId === doc.id;
          const confirming = confirmArchiveId === doc.id;

          return (
            <article
              key={doc.id}
              className="flex flex-col gap-4 p-4 transition-colors duration-150 hover:bg-[#F5F6FC]/55 sm:p-5 lg:flex-row lg:items-center lg:justify-between motion-reduce:transition-none"
            >
              {/* Primary Document Identity & Preview */}
              <div className="min-w-0 flex-1 space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onInspect(doc)}
                    className="text-left font-sans text-sm font-bold text-[#202B45] transition-colors hover:text-[#4958C8] focus-visible:underline focus-visible:outline-none sm:text-base"
                  >
                    {doc.title}
                  </button>

                  <span className="inline-flex items-center gap-1 rounded-md border border-[#E6E8F2] bg-[#F5F6FC] px-2 py-0.5 text-[11px] font-medium text-[#68738A]">
                    <FileText className="h-3 w-3" aria-hidden="true" />
                    <span>{CATEGORY_LABELS[doc.category] ?? doc.category}</span>
                  </span>
                </div>

                {doc.title_hi?.trim() ? (
                  <p className="text-xs font-medium text-[#68738A]">{doc.title_hi.trim()}</p>
                ) : null}

                <p className="line-clamp-2 text-xs leading-relaxed text-[#68738A]">
                  {doc.raw_content}
                </p>

                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                  <KnowledgeAudienceBadge audience={doc.audience} />
                  <KnowledgeStatusBadge
                    status={doc.status}
                    expiresOn={doc.expires_on}
                    todayYmd={todayYmd}
                  />
                  {doc.expires_on ? (
                    <span className="text-[11px] text-[#68738A] tabular-nums">
                      Expires {formatIstDate(doc.expires_on)}
                    </span>
                  ) : null}
                  <span className="text-[11px] text-[#68738A] tabular-nums">
                    Updated {formatIstDateTime(doc.updated_at)}
                  </span>
                </div>
              </div>

              {/* Row Actions (strictly backed by live GET/PATCH/DELETE routes) */}
              <div className="flex shrink-0 flex-wrap items-center gap-2">
                {confirming ? (
                  <div
                    role="group"
                    aria-label="Confirm archive document"
                    className="flex items-center gap-2 rounded-xl border border-[#F18B78]/50 bg-[#FCE9E5]/70 px-3 py-1.5"
                  >
                    <span className="text-xs font-semibold text-[#9A3412]">Archive doc?</span>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => {
                        setConfirmArchiveId(null);
                        void onArchive(doc);
                      }}
                      className="rounded-lg bg-[#9A3412] px-2.5 py-1 text-xs font-semibold text-white hover:bg-[#7C2D12] disabled:opacity-50"
                    >
                      {isBusy ? "Archiving..." : "Confirm"}
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => setConfirmArchiveId(null)}
                      className="rounded-lg bg-white px-2.5 py-1 text-xs font-medium text-[#202B45] hover:bg-[#F5F6FC]"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => onInspect(doc)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[#E6E8F2] bg-white px-3 py-1.5 text-xs font-semibold text-[#202B45] transition-colors hover:border-[#5867D9] hover:text-[#4958C8]"
                    >
                      <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Inspect</span>
                    </button>

                    {canManage ? (
                      <>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => onEdit(doc)}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-[#E6E8F2] bg-white px-3 py-1.5 text-xs font-semibold text-[#202B45] transition-colors hover:border-[#4958C8] hover:text-[#4958C8] disabled:opacity-50"
                        >
                          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Edit</span>
                        </button>

                        {doc.status === "active" ? (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => setConfirmArchiveId(doc.id)}
                            className="inline-flex items-center gap-1.5 rounded-xl border border-[#F18B78]/40 bg-white px-3 py-1.5 text-xs font-semibold text-[#9A3412] transition-colors hover:bg-[#FCE9E5]/60 disabled:opacity-50"
                          >
                            <Archive className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Archive</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void onRestore(doc)}
                            className="inline-flex items-center gap-1.5 rounded-xl border border-[#087F63]/35 bg-[#DDF3E9]/50 px-3 py-1.5 text-xs font-semibold text-[#087F63] transition-colors hover:bg-[#DDF3E9] disabled:opacity-50"
                          >
                            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>{isBusy ? "Restoring..." : "Restore"}</span>
                          </button>
                        )}
                      </>
                    ) : null}
                  </>
                )}
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
