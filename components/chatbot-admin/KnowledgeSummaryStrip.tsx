import { CheckCircle2, Globe, Lock, Users } from "lucide-react";
import { getDocumentExpiryState, type SchoolKnowledgeDoc } from "./types";

export interface KnowledgeSummaryStripProps {
  docs: readonly SchoolKnowledgeDoc[];
  todayYmd: string;
}

/**
 * Computes all 4 Knowledge Health cards strictly from returned API rows.
 */
export function KnowledgeSummaryStrip({ docs, todayYmd }: KnowledgeSummaryStripProps) {
  const activeDocs = docs.filter((d) => d.status === "active");
  const archivedCount = docs.length - activeDocs.length;

  const publicActiveCount = activeDocs.filter((d) => d.audience === "public").length;
  const familyActiveCount = activeDocs.filter((d) => d.audience === "students_parents").length;
  const staffActiveCount = activeDocs.filter((d) => d.audience === "staff_only").length;

  const reviewExpiryCount = activeDocs.filter((d) => {
    const state = getDocumentExpiryState(d.expires_on, todayYmd);
    return state === "expired" || state === "expiring_soon";
  }).length;

  return (
    <section
      aria-label="Knowledge health summary"
      className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4"
    >
      <article className="rounded-2xl border border-[#E6E8F2] bg-white p-4 shadow-xs">
        <div className="flex items-start justify-between gap-2">
          <p className="text-xs font-semibold text-[#68738A]">Active Documents</p>
          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#DDF3E9] text-[#087F63]">
            <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
          </span>
        </div>
        <p className="mt-2 font-sans text-2xl font-bold text-[#202B45] tabular-nums">
          {activeDocs.length}
        </p>
        <p className="mt-1 text-xs text-[#68738A]">
          {archivedCount > 0 ? `${archivedCount} archived in library` : `${docs.length} total documents`}
        </p>
      </article>

      <article className="rounded-2xl border border-[#42BDE8]/35 bg-white p-4 shadow-xs">
        <div className="flex items-start justify-between gap-2">
          <p className="text-xs font-semibold text-[#68738A]">Public Website Scope</p>
          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#E7F6FC] text-[#0369A1]">
            <Globe className="h-4 w-4" aria-hidden="true" />
          </span>
        </div>
        <p className="mt-2 font-sans text-2xl font-bold text-[#202B45] tabular-nums">
          {publicActiveCount}
        </p>
        <p className="mt-1 text-xs text-[#68738A]">
          Active docs open to public visitors
        </p>
      </article>

      <article className="rounded-2xl border border-[#4958C8]/20 bg-white p-4 shadow-xs">
        <div className="flex items-start justify-between gap-2">
          <p className="text-xs font-semibold text-[#68738A]">Students &amp; Parents Scope</p>
          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#EDEBFF] text-[#4958C8]">
            <Users className="h-4 w-4" aria-hidden="true" />
          </span>
        </div>
        <p className="mt-2 font-sans text-2xl font-bold text-[#202B45] tabular-nums">
          {familyActiveCount}
        </p>
        <p className="mt-1 text-xs text-[#68738A]">
          Active docs for signed-in families
        </p>
      </article>

      <article
        className={`rounded-2xl border p-4 shadow-xs ${
          reviewExpiryCount > 0
            ? "border-[#E58A35]/40 bg-[#FFF2DA]/45"
            : "border-[#E6E8F2] bg-white"
        }`}
      >
        <div className="flex items-start justify-between gap-2">
          <p className="text-xs font-semibold text-[#68738A]">Staff Only / Needs Review</p>
          <span
            className={`flex h-8 w-8 items-center justify-center rounded-xl ${
              reviewExpiryCount > 0
                ? "bg-[#FCE9E5] text-[#9A3412]"
                : "bg-[#202B45]/10 text-[#202B45]"
            }`}
          >
            <Lock className="h-4 w-4" aria-hidden="true" />
          </span>
        </div>
        <p className="mt-2 font-sans text-2xl font-bold text-[#202B45] tabular-nums">
          {staffActiveCount}
        </p>
        <p className="mt-1 text-xs text-[#68738A]">
          {reviewExpiryCount > 0
            ? `${reviewExpiryCount} expiring or expired active doc${reviewExpiryCount === 1 ? "" : "s"}`
            : "Internal staff policies & notices"}
        </p>
      </article>
    </section>
  );
}
