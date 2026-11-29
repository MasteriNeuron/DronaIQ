"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BookOpen, Plus, Sparkles } from "lucide-react";
import { AccessDeniedState } from "@/components/portal/AccessDeniedState";
import { PortalErrorState } from "@/components/portal/PortalErrorState";
import { PortalApiError } from "@/lib/portal/api";
import { getIstTodayYmd } from "@/lib/portal/format";
import {
  archiveKnowledgeDocument,
  createKnowledgeDocument,
  listKnowledgeDocuments,
  updateKnowledgeDocument,
} from "./api";
import { KnowledgeDetailDrawer } from "./KnowledgeDetailDrawer";
import { KnowledgeDocumentList } from "./KnowledgeDocumentList";
import {
  KnowledgeEditorDrawer,
  type KnowledgeEditorInitialDraft,
} from "./KnowledgeEditorDrawer";
import {
  KnowledgeFilterBar,
  type AudienceFilterValue,
  type StatusFilterValue,
} from "./KnowledgeFilterBar";
import { KnowledgeHeader } from "./KnowledgeHeader";
import { KnowledgeSummaryStrip } from "./KnowledgeSummaryStrip";
import {
  getDocumentExpiryState,
  type CreateKnowledgeDocInput,
  type KnowledgeCategory,
  type SchoolKnowledgeDoc,
  type UpdateKnowledgeDocInput,
} from "./types";

export interface KnowledgeBaseAdminStudioProps {
  /** Authoritative school name; omitted falls back neutrally to `"School AI Knowledge Base"`. */
  schoolName?: string | null;
  /** Whether write controls (`+ Add`, `Edit`, `Archive`, `Restore`) are shown (default `true`). */
  canManage?: boolean;
  onDocumentsChanged?: () => void;
  className?: string;
}

const STARTER_TOPIC_SUGGESTIONS: readonly {
  title: string;
  category: KnowledgeCategory;
}[] = [
  { title: "School Handbook & Code of Conduct", category: "handbook" },
  { title: "Admission FAQs & Eligibility", category: "admissions" },
  { title: "Fee Policy & Payment Schedule", category: "fee_policy" },
  { title: "Academic Calendar & Examination Rules", category: "exam_policy" },
  { title: "School Rules & Uniform Guidelines", category: "uniform" },
];

function StudioSkeleton() {
  return (
    <div className="space-y-5" aria-busy="true" aria-label="Loading AI knowledge studio">
      <div className="h-24 animate-pulse motion-reduce:animate-none rounded-2xl border border-white/70 bg-white/75" />
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="h-28 animate-pulse motion-reduce:animate-none rounded-2xl border border-[#E6E8F2] bg-white" />
        ))}
      </div>
      <div className="h-24 animate-pulse motion-reduce:animate-none rounded-2xl border border-white/70 bg-white/75" />
      <div className="space-y-2 rounded-2xl border border-[#E6E8F2] bg-white p-5">
        {[0, 1, 2].map((r) => (
          <div key={r} className="h-20 animate-pulse motion-reduce:animate-none rounded-xl bg-[#F5F6FC]" />
        ))}
      </div>
    </div>
  );
}

/**
 * Reusable AI Knowledge Base Admin Studio for DronaIQ institutional governance.
 */
export function KnowledgeBaseAdminStudio({
  schoolName,
  canManage = true,
  onDocumentsChanged,
  className = "",
}: KnowledgeBaseAdminStudioProps) {
  const [docs, setDocs] = useState<SchoolKnowledgeDoc[]>([]);
  const [hasLoadedOnce, setHasLoadedOnce] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<PortalApiError | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busyDocId, setBusyDocId] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState("");
  const [audienceFilter, setAudienceFilter] = useState<AudienceFilterValue>("all");
  const [statusFilter, setStatusFilter] = useState<StatusFilterValue>("all");

  const [inspectedDoc, setInspectedDoc] = useState<SchoolKnowledgeDoc | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingDoc, setEditingDoc] = useState<SchoolKnowledgeDoc | null>(null);
  const [starterDraft, setStarterDraft] = useState<KnowledgeEditorInitialDraft | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const todayYmd = getIstTodayYmd();

  const toError = useCallback((err: unknown): PortalApiError => {
    if (err instanceof PortalApiError) return err;
    return new PortalApiError(
      "server",
      500,
      "unexpected_error",
      "Unable to load the AI knowledge library right now.",
    );
  }, []);

  const loadDocuments = useCallback(
    async (isManualRefresh: boolean) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      if (isManualRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setError(null);

      try {
        const items = await listKnowledgeDocuments(controller.signal);
        if (controller.signal.aborted) return;
        setDocs(items);
        setHasLoadedOnce(true);
        setError(null);
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setError(toError(err));
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [toError],
  );

  useEffect(() => {
    const controller = new AbortController();
    abortRef.current = controller;

    void (async () => {
      try {
        const items = await listKnowledgeDocuments(controller.signal);
        if (controller.signal.aborted) return;
        setDocs(items);
        setHasLoadedOnce(true);
        setError(null);
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setError(toError(err));
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    })();

    return () => controller.abort();
  }, [toError]);

  const filteredDocs = useMemo(() => {
    const needle = searchQuery.trim().toLowerCase();

    return docs.filter((doc) => {
      if (audienceFilter !== "all" && doc.audience !== audienceFilter) return false;

      if (statusFilter === "active" && doc.status !== "active") return false;
      if (statusFilter === "archived" && doc.status !== "archived") return false;
      if (statusFilter === "needs_review") {
        if (doc.status !== "active") return false;
        const exp = getDocumentExpiryState(doc.expires_on, todayYmd);
        if (exp !== "expired" && exp !== "expiring_soon") return false;
      }

      if (needle) {
        const hay = `${doc.title} ${doc.title_hi ?? ""} ${doc.category} ${doc.raw_content}`.toLowerCase();
        if (!hay.includes(needle)) return false;
      }

      return true;
    });
  }, [audienceFilter, docs, searchQuery, statusFilter, todayYmd]);

  const handleOpenCreate = (draft?: KnowledgeEditorInitialDraft) => {
    setEditingDoc(null);
    setStarterDraft(draft ?? null);
    setEditorOpen(true);
  };

  const handleOpenEdit = (doc: SchoolKnowledgeDoc) => {
    setInspectedDoc(null);
    setEditingDoc(doc);
    setStarterDraft(null);
    setEditorOpen(true);
  };

  const handleCreateDoc = async (input: CreateKnowledgeDocInput) => {
    setActionError(null);
    await createKnowledgeDocument(input);
    await loadDocuments(true);
    onDocumentsChanged?.();
  };

  const handleUpdateDoc = async (id: string, input: UpdateKnowledgeDocInput) => {
    setActionError(null);
    await updateKnowledgeDocument(id, input);
    await loadDocuments(true);
    onDocumentsChanged?.();
  };

  const handleArchiveDoc = async (doc: SchoolKnowledgeDoc) => {
    setBusyDocId(doc.id);
    setActionError(null);
    try {
      await archiveKnowledgeDocument(doc.id);
      if (inspectedDoc?.id === doc.id) setInspectedDoc(null);
      await loadDocuments(true);
      onDocumentsChanged?.();
    } catch (err) {
      setActionError(
        err instanceof PortalApiError ? err.message : "Could not archive this document.",
      );
    } finally {
      setBusyDocId(null);
    }
  };

  const handleRestoreDoc = async (doc: SchoolKnowledgeDoc) => {
    setBusyDocId(doc.id);
    setActionError(null);
    try {
      await updateKnowledgeDocument(doc.id, { status: "active" });
      await loadDocuments(true);
      onDocumentsChanged?.();
    } catch (err) {
      setActionError(
        err instanceof PortalApiError ? err.message : "Could not restore this document.",
      );
    } finally {
      setBusyDocId(null);
    }
  };

  const handleClearFilters = () => {
    setSearchQuery("");
    setAudienceFilter("all");
    setStatusFilter("all");
  };

  if (!loading && error?.kind === "unauthorized") {
    return (
      <div className={`rounded-3xl bg-[#F5F6FC] p-4 sm:p-6 ${className}`}>
        <AccessDeniedState mode="unauthorized" signInHref="/login" />
      </div>
    );
  }

  if (!loading && error?.kind === "forbidden") {
    return (
      <div className={`rounded-3xl bg-[#F5F6FC] p-4 sm:p-6 ${className}`}>
        <AccessDeniedState
          mode="forbidden"
          forbiddenTitle="Administrator access required."
          forbiddenDescription="Only authorised principals and school office administrators may govern the AI knowledge library."
          fallbackHref="/dashboard"
        />
      </div>
    );
  }

  if (loading && !hasLoadedOnce) {
    return (
      <div className={`rounded-3xl bg-[#F5F6FC] p-4 sm:p-6 ${className}`}>
        <StudioSkeleton />
      </div>
    );
  }

  if (error && !hasLoadedOnce) {
    return (
      <div className={`rounded-3xl bg-[#F5F6FC] p-4 sm:p-6 ${className}`}>
        <PortalErrorState
          title="Unable to load AI Knowledge Base"
          message={error.message}
          onRetry={() => void loadDocuments(false)}
          retrying={refreshing}
        />
      </div>
    );
  }

  return (
    <div className={`space-y-5 rounded-3xl bg-[#F5F6FC] p-4 text-[#202B45] sm:p-6 ${className}`}>
      {error && hasLoadedOnce ? (
        <PortalErrorState
          compact
          message={`Showing last synced documents — ${error.message}`}
          onRetry={() => void loadDocuments(true)}
          retrying={refreshing}
        />
      ) : null}

      {actionError ? (
        <div
          role="alert"
          className="rounded-xl border border-[#F18B78]/60 bg-[#FCE9E5] px-4 py-3 text-xs font-medium text-[#9A3412]"
        >
          {actionError}
        </div>
      ) : null}

      <KnowledgeHeader
        schoolName={schoolName}
        canManage={canManage}
        refreshing={refreshing}
        onRefresh={() => void loadDocuments(true)}
        onOpenCreate={() => handleOpenCreate()}
      />

      <KnowledgeSummaryStrip docs={docs} todayYmd={todayYmd} />

      {docs.length === 0 ? (
        <section
          aria-label="Empty AI knowledge library"
          className="rounded-2xl border border-[#E6E8F2] bg-white p-6 text-center shadow-xs sm:p-8"
        >
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#EDEBFF] text-[#4958C8]">
            <Sparkles className="h-6 w-6" aria-hidden="true" />
          </div>
          <h2 className="mt-4 font-sans text-lg font-bold text-[#202B45]">
            Your school&apos;s AI knowledge library is ready to grow.
          </h2>
          <p className="mx-auto mt-1.5 max-w-lg text-xs leading-relaxed text-[#68738A]">
            No knowledge documents have been saved yet. Choose a suggested starter topic below to compose your first institutional document, or create a custom entry.
          </p>

          {canManage ? (
            <>
              <div className="mx-auto mt-5 max-w-2xl">
                <p className="mb-2 text-[11px] font-semibold tracking-wider text-[#68738A] uppercase">
                  Suggested starting topics (templates — not saved yet)
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2">
                  {STARTER_TOPIC_SUGGESTIONS.map((topic) => (
                    <button
                      key={topic.title}
                      type="button"
                      onClick={() => handleOpenCreate(topic)}
                      className="inline-flex items-center gap-1.5 rounded-full border border-[#E6E8F2] bg-[#F5F6FC] px-3.5 py-1.5 text-xs font-semibold text-[#202B45] transition-colors hover:border-[#4958C8] hover:bg-[#EDEBFF] hover:text-[#4958C8]"
                    >
                      <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{topic.title}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="mt-6">
                <button
                  type="button"
                  onClick={() => handleOpenCreate()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#4958C8] px-5 py-2.5 text-xs font-semibold text-white shadow-xs hover:bg-[#5867D9]"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  <span>Add Knowledge Document</span>
                </button>
              </div>
            </>
          ) : null}
        </section>
      ) : (
        <>
          <KnowledgeFilterBar
            docs={docs}
            todayYmd={todayYmd}
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
            audienceFilter={audienceFilter}
            onAudienceChange={setAudienceFilter}
            statusFilter={statusFilter}
            onStatusChange={setStatusFilter}
            onClearFilters={handleClearFilters}
          />

          {filteredDocs.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[#E6E8F2] bg-white px-6 py-10 text-center">
              <p className="font-sans text-sm font-semibold text-[#202B45]">
                No knowledge documents match your current filters
              </p>
              <p className="mt-1 text-xs text-[#68738A]">
                Try broadening your search query or switching audience/status filters.
              </p>
              <button
                type="button"
                onClick={handleClearFilters}
                className="mt-4 inline-flex items-center rounded-xl border border-[#E6E8F2] bg-[#F5F6FC] px-4 py-2 text-xs font-semibold text-[#4958C8] hover:border-[#4958C8]"
              >
                Clear filters
              </button>
            </div>
          ) : (
            <KnowledgeDocumentList
              docs={filteredDocs}
              todayYmd={todayYmd}
              canManage={canManage}
              busyDocId={busyDocId}
              onInspect={setInspectedDoc}
              onEdit={handleOpenEdit}
              onArchive={handleArchiveDoc}
              onRestore={handleRestoreDoc}
            />
          )}
        </>
      )}

      <KnowledgeDetailDrawer
        doc={inspectedDoc}
        schoolName={schoolName}
        todayYmd={todayYmd}
        canManage={canManage}
        onClose={() => setInspectedDoc(null)}
        onEdit={handleOpenEdit}
        onArchive={handleArchiveDoc}
      />

      <KnowledgeEditorDrawer
        open={editorOpen}
        editingDoc={editingDoc}
        initialDraft={starterDraft}
        onClose={() => setEditorOpen(false)}
        onCreate={handleCreateDoc}
        onUpdate={handleUpdateDoc}
      />
    </div>
  );
}
