import { Search, X } from "lucide-react";
import { getDocumentExpiryState, type KnowledgeAudience, type SchoolKnowledgeDoc } from "./types";

export type AudienceFilterValue = "all" | KnowledgeAudience;
export type StatusFilterValue = "all" | "active" | "archived" | "needs_review";

export interface KnowledgeFilterBarProps {
  docs: readonly SchoolKnowledgeDoc[];
  todayYmd: string;
  searchQuery: string;
  onSearchChange: (value: string) => void;
  audienceFilter: AudienceFilterValue;
  onAudienceChange: (value: AudienceFilterValue) => void;
  statusFilter: StatusFilterValue;
  onStatusChange: (value: StatusFilterValue) => void;
  onClearFilters: () => void;
}

/**
 * Floating glassmorphic search and governance filter bar with accurate live counts.
 */
export function KnowledgeFilterBar({
  docs,
  todayYmd,
  searchQuery,
  onSearchChange,
  audienceFilter,
  onAudienceChange,
  statusFilter,
  onStatusChange,
  onClearFilters,
}: KnowledgeFilterBarProps) {
  const countsByAudience: Record<AudienceFilterValue, number> = {
    all: docs.length,
    public: docs.filter((d) => d.audience === "public").length,
    students_parents: docs.filter((d) => d.audience === "students_parents").length,
    staff_only: docs.filter((d) => d.audience === "staff_only").length,
  };

  const reviewCount = docs.filter((d) => {
    if (d.status !== "active") return false;
    const s = getDocumentExpiryState(d.expires_on, todayYmd);
    return s === "expired" || s === "expiring_soon";
  }).length;

  const hasActiveFilter =
    searchQuery.trim().length > 0 || audienceFilter !== "all" || statusFilter !== "all";

  const audienceOptions: Array<{ value: AudienceFilterValue; label: string }> = [
    { value: "all", label: "All" },
    { value: "public", label: "Public" },
    { value: "students_parents", label: "Students & Parents" },
    { value: "staff_only", label: "Staff Only" },
  ];

  const statusOptions: Array<{ value: StatusFilterValue; label: string }> = [
    { value: "all", label: "All statuses" },
    { value: "active", label: "Active" },
    { value: "needs_review", label: `Expiring / Expired (${reviewCount})` },
    { value: "archived", label: "Archived" },
  ];

  return (
    <section
      aria-label="Search and filter knowledge documents"
      className="space-y-3 rounded-2xl border border-white/70 bg-white/75 p-4 shadow-xs backdrop-blur-xl"
    >
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        {/* Search Input */}
        <div className="relative min-w-0 flex-1 lg:max-w-md">
          <Search
            className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#68738A]"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search titles, categories, or document content..."
            aria-label="Search knowledge documents"
            className="w-full rounded-xl border border-[#E6E8F2] bg-white py-2 pr-9 pl-10 text-sm text-[#202B45] placeholder:text-[#68738A] focus:border-[#5867D9] focus:outline-none"
          />
          {searchQuery ? (
            <button
              type="button"
              onClick={() => onSearchChange("")}
              aria-label="Clear search query"
              className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-md p-1 text-[#68738A] hover:bg-[#F5F6FC] hover:text-[#202B45]"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          ) : null}
        </div>

        {/* Status Selector */}
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="kb-status-filter" className="text-xs font-semibold text-[#68738A]">
            Status:
          </label>
          <select
            id="kb-status-filter"
            value={statusFilter}
            onChange={(e) => onStatusChange(e.target.value as StatusFilterValue)}
            className="rounded-xl border border-[#E6E8F2] bg-white px-3 py-2 text-xs font-semibold text-[#202B45] focus:border-[#5867D9] focus:outline-none"
          >
            {statusOptions.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>

          {hasActiveFilter ? (
            <button
              type="button"
              onClick={onClearFilters}
              className="inline-flex items-center gap-1 rounded-xl border border-[#E6E8F2] bg-white px-3 py-2 text-xs font-semibold text-[#4958C8] hover:border-[#4958C8]"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Clear filters</span>
            </button>
          ) : null}
        </div>
      </div>

      {/* Audience Governance Filter Pills */}
      <div
        role="group"
        aria-label="Filter by audience visibility"
        className="flex flex-wrap items-center gap-2"
      >
        {audienceOptions.map((opt) => {
          const selected = audienceFilter === opt.value;
          return (
            <button
              key={opt.value}
              type="button"
              onClick={() => onAudienceChange(opt.value)}
              aria-pressed={selected}
              className={`inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors duration-150 motion-reduce:transition-none ${
                selected
                  ? "bg-[#4958C8] text-white shadow-xs"
                  : "border border-[#E6E8F2] bg-white text-[#202B45] hover:border-[#5867D9] hover:text-[#4958C8]"
              }`}
            >
              <span>{opt.label}</span>
              <span
                className={`rounded-full px-1.5 py-0.2 text-[11px] tabular-nums ${
                  selected ? "bg-white/20 text-white" : "bg-[#F5F6FC] text-[#68738A]"
                }`}
              >
                {countsByAudience[opt.value]}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
