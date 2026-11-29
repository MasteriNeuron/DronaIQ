import { Award, GraduationCap, Trophy } from "lucide-react";
import { PortalEmptyState } from "@/components/portal/PortalEmptyState";
import { SectionCard } from "@/components/portal/SectionCard";
import { StatusBadge, type StatusBadgeVariant } from "@/components/portal/StatusBadge";
import { formatIstDate, formatPct } from "@/lib/portal/format";
import type { ExamTermItem } from "@/lib/portal/types";
import type {
  HouseLeaderboardStanding,
  StudentLatestReportCard,
  StudentReportCardSummary,
} from "./types";

export interface AcademicsAndRecognitionSectionProps {
  latestReportCard: StudentLatestReportCard | null;
  reportCards: readonly StudentReportCardSummary[];
  examTerms: readonly ExamTermItem[];
  houseStandings: readonly HouseLeaderboardStanding[];
  housesUnavailableReason: string | null;
}

const TERM_VARIANT: Record<ExamTermItem["status"], StatusBadgeVariant> = {
  published: "success",
  scheduled: "info",
  marks_entry: "info",
  moderated: "info",
  locked: "neutral",
  draft: "neutral",
};

const TERM_LABEL: Record<ExamTermItem["status"], string> = {
  published: "Published",
  scheduled: "Scheduled",
  marks_entry: "In assessment",
  moderated: "Moderated",
  locked: "Locked",
  draft: "Draft",
};

const RANK_PILL_STYLE: Record<number, string> = {
  1: "bg-[#FEF3C7] text-[#92400A] border-[#FDE68A]",
  2: "bg-[#EEF2FF] text-[#3730A3] border-[#C7D2FE]",
  3: "bg-[#FFF1E6] text-[#9A3412] border-[#FED7AA]",
};

export function AcademicsAndRecognitionSection({
  latestReportCard,
  reportCards,
  examTerms,
  houseStandings,
  housesUnavailableReason,
}: AcademicsAndRecognitionSectionProps) {
  const termNameById = new Map(examTerms.map((t) => [t.id, t.name]));

  const cardsToShow: Array<{
    id: string;
    termName: string;
    overall_pct: number | null;
    overall_grade: string | null;
    result_status: string | null;
    published_at: string | null;
  }> = [];

  if (reportCards.length > 0) {
    for (const rc of reportCards) {
      cardsToShow.push({
        id: rc.id,
        termName: termNameById.get(rc.exam_term_id) ?? "Exam Term",
        overall_pct: rc.overall_pct,
        overall_grade: rc.overall_grade,
        result_status: rc.result_status,
        published_at: rc.published_at,
      });
    }
  } else if (latestReportCard) {
    cardsToShow.push({
      id: latestReportCard.id,
      termName: termNameById.get(latestReportCard.exam_term_id) ?? "Latest Term",
      overall_pct: latestReportCard.overall_pct,
      overall_grade: latestReportCard.overall_grade,
      result_status: latestReportCard.result_status,
      published_at: latestReportCard.published_at,
    });
  }

  const visibleTerms = examTerms.filter((t) => t.status !== "draft").slice(0, 4);

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
      {/* Published Results & Exam Schedule */}
      <SectionCard
        id="results"
        title="Exams & Published Results"
        description="Your published report cards and current examination terms"
        empty={{
          isEmpty: cardsToShow.length === 0 && visibleTerms.length === 0,
          content: (
            <PortalEmptyState
              icon={<GraduationCap className="h-5 w-5 text-[#4338CA]" />}
              title="No published results or active exam terms"
              message="Once your school publishes report cards or schedules an exam term, they will appear here."
            />
          ),
        }}
        className="rounded-[20px] border-[#EAE4DA]"
      >
        <div className="space-y-4">
          {cardsToShow.length > 0 ? (
            <div className="space-y-2.5">
              {cardsToShow.map((rc) => (
                <article
                  key={rc.id}
                  className="rounded-[16px] border border-[#EAE4DA] bg-gradient-to-r from-[#FFFDF9] to-[#EEF2FF]/50 p-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#FEF3C7] text-[#B45309]">
                        <Award className="h-4 w-4" aria-hidden="true" />
                      </div>
                      <div>
                        <h3 className="font-sans text-sm font-semibold text-[#17243D]">
                          {rc.termName}
                        </h3>
                        {rc.published_at ? (
                          <p className="text-xs text-[#64748B]">
                            Published {formatIstDate(rc.published_at)}
                          </p>
                        ) : null}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {rc.overall_pct !== null ? (
                        <span className="rounded-lg bg-[#1E293B] px-2.5 py-1 text-xs font-bold text-white tabular-nums">
                          {formatPct(rc.overall_pct)}
                        </span>
                      ) : null}
                      {rc.overall_grade ? (
                        <StatusBadge variant="info" showDot={false}>
                          Grade {rc.overall_grade}
                        </StatusBadge>
                      ) : null}
                      {rc.result_status ? (
                        <StatusBadge
                          variant={
                            rc.result_status === "compartment"
                              ? "warning"
                              : rc.result_status === "detained"
                                ? "danger"
                                : "success"
                          }
                        >
                          {rc.result_status}
                        </StatusBadge>
                      ) : null}
                    </div>
                  </div>
                </article>
              ))}
            </div>
          ) : null}

          {visibleTerms.length > 0 ? (
            <div className={cardsToShow.length > 0 ? "border-t border-[#EAE4DA] pt-3.5" : ""}>
              <p className="mb-2 text-xs font-semibold text-[#64748B]">Examination Terms</p>
              <ul className="space-y-2">
                {visibleTerms.map((term) => (
                  <li
                    key={term.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#EAE4DA] bg-[#FAF7F2]/60 px-3.5 py-2.5 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-[#17243D]">{term.name}</p>
                      {term.starts_on ? (
                        <p className="mt-0.5 text-[#64748B]">
                          {formatIstDate(term.starts_on)}
                          {term.ends_on ? ` – ${formatIstDate(term.ends_on)}` : ""}
                        </p>
                      ) : null}
                    </div>
                    <StatusBadge variant={TERM_VARIANT[term.status]} showDot={false}>
                      {TERM_LABEL[term.status]}
                    </StatusBadge>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      </SectionCard>

      {/* School House Standings (real co-curricular recognition when available) */}
      <SectionCard
        id="recognition"
        title="House Standings & Recognition"
        description="Official school house points leaderboard"
        empty={{
          isEmpty: Boolean(housesUnavailableReason) || houseStandings.length === 0,
          content: (
            <PortalEmptyState
              icon={<Trophy className="h-5 w-5 text-[#B45309]" />}
              title="No house standings published"
              message={
                housesUnavailableReason
                  ? "House leaderboard data is currently unavailable."
                  : "School house points and recognition standings will appear once recorded."
              }
            />
          ),
        }}
        className="rounded-[20px] border-[#EAE4DA]"
      >
        <ol className="space-y-2.5">
          {houseStandings.map((house) => {
            const rankClass =
              RANK_PILL_STYLE[house.rank] ?? "bg-[#F5F7F8] text-[#475569] border-[#EAE4DA]";

            return (
              <li
                key={house.house_id}
                className="flex items-center justify-between gap-3 rounded-[16px] border border-[#EAE4DA] bg-white px-4 py-3"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span
                    className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border text-xs font-bold tabular-nums ${rankClass}`}
                  >
                    #{house.rank}
                  </span>
                  <div className="min-w-0">
                    <p className="truncate font-sans text-sm font-semibold text-[#17243D]">
                      {house.house_name}
                    </p>
                    {house.motto ? (
                      <p className="truncate text-xs text-[#64748B]">{house.motto}</p>
                    ) : null}
                  </div>
                </div>

                <span className="shrink-0 rounded-full bg-[#1E293B] px-3 py-1 text-xs font-bold text-white tabular-nums">
                  {house.total_points} pts
                </span>
              </li>
            );
          })}
        </ol>
      </SectionCard>
    </div>
  );
}
