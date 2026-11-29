import { Plus, RefreshCw, Sparkles } from "lucide-react";

export interface KnowledgeHeaderProps {
  schoolName?: string | null;
  canManage: boolean;
  refreshing: boolean;
  onRefresh: () => void;
  onOpenCreate: () => void;
}

/**
 * Selective glassmorphic top studio header introducing the AI Knowledge Base Studio.
 */
export function KnowledgeHeader({
  schoolName,
  canManage,
  refreshing,
  onRefresh,
  onOpenCreate,
}: KnowledgeHeaderProps) {
  const studioTitle = schoolName?.trim()
    ? `${schoolName.trim()} AI Knowledge Base`
    : "School AI Knowledge Base";

  return (
    <header className="relative overflow-hidden rounded-2xl border border-white/70 bg-white/75 p-5 shadow-sm backdrop-blur-xl sm:p-6">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex min-w-0 items-start gap-3.5">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-[#4958C8] via-[#5867D9] to-[#8975E8] text-white shadow-sm">
            <Sparkles className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-sans text-xl font-bold tracking-tight text-[#202B45] sm:text-2xl">
                {studioTitle}
              </h1>
              <span className="inline-flex items-center rounded-full border border-[#8975E8]/30 bg-[#EDEBFF] px-2.5 py-0.5 text-[11px] font-semibold text-[#4958C8]">
                AI Governance Studio
              </span>
            </div>
            <p className="mt-1 text-sm text-[#68738A]">
              Manage the trusted information that powers your School AI Companion.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={onRefresh}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#E6E8F2] bg-white px-3.5 py-2 text-xs font-semibold text-[#202B45] transition-opacity duration-200 hover:border-[#5867D9] hover:text-[#4958C8] disabled:opacity-60 motion-reduce:transition-none"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${refreshing ? "animate-spin motion-reduce:animate-none" : ""}`}
              aria-hidden="true"
            />
            <span>{refreshing ? "Refreshing..." : "Refresh"}</span>
          </button>

          {canManage ? (
            <button
              type="button"
              onClick={onOpenCreate}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#4958C8] px-4 py-2 text-xs font-semibold text-white shadow-xs transition-colors duration-200 hover:bg-[#5867D9] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4958C8] motion-reduce:transition-none"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Add Knowledge Document</span>
            </button>
          ) : null}
        </div>
      </div>
    </header>
  );
}
