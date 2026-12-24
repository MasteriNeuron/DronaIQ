import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ApiError } from "@/lib/api/errors";
import { createExamsService } from "@/lib/modules/exams/service";
import { createResultsService, type ResultsActor } from "./service";

/**
 * Single-authority read bridge reconciling canonical Module 10 `report_card_versions`
 * with historical `026` `public.report_cards` rows (never deletes or overwrites legacy data).
 *
 * Authority rule:
 * - Canonical `report_card_versions` ALWAYS wins when present for `(exam_term_id, student_id)`.
 * - Legacy `report_cards` rows are returned read-only with `authority_source: "legacy_026"`
 *   only when no canonical Module 10 version exists for that `(exam_term_id, student_id)`.
 * - Unauthorized or missing single-card lookups always return 404 (never leaking existence).
 */
export async function listUnifiedReportCards(
  db: SupabaseClient,
  actor: ResultsActor,
  filters: { exam_term_id?: string; section_id?: string; student_id?: string } = {},
) {
  const resultsSvc = createResultsService(db);
  const examsSvc = createExamsService(db);

  const [canonical, legacy] = await Promise.all([
    resultsSvc.listReportCardVersions(actor, filters),
    examsSvc.listReportCards(actor, filters),
  ]);

  const canonicalKeys = new Set<string>();
  const unified: Array<Record<string, unknown>> = [];

  for (const rc of canonical as Array<Record<string, unknown>>) {
    const key = `${String(rc.exam_term_id)}:${String(rc.student_id)}`;
    canonicalKeys.add(key);
    unified.push({ ...rc, authority_source: "m10_canonical" });
  }

  for (const lc of legacy as Array<Record<string, unknown>>) {
    const key = `${String(lc.exam_term_id)}:${String(lc.student_id)}`;
    if (canonicalKeys.has(key)) continue;
    unified.push({ ...lc, authority_source: "legacy_026" });
  }

  return unified;
}

export async function getUnifiedReportCard(
  db: SupabaseClient,
  actor: ResultsActor,
  id: string,
) {
  const resultsSvc = createResultsService(db);
  try {
    const card = await resultsSvc.getReportCardVersion(actor, id);
    return { ...card, authority_source: "m10_canonical" as const };
  } catch (err) {
    if (!(err instanceof ApiError) || err.status !== 404) throw err;
  }

  const examsSvc = createExamsService(db);
  try {
    const legacy = await examsSvc.getReportCard(actor, id);
    return { ...legacy, authority_source: "legacy_026" as const };
  } catch (err) {
    // Normalize 403 -> 404 so parents/students/unassigned teachers cannot probe report card IDs.
    if (err instanceof ApiError && (err.status === 403 || err.status === 404)) {
      throw new ApiError(404, "not_found");
    }
    throw err;
  }
}
