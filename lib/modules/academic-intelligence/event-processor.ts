import type { EvidenceType } from "./engine";

/** Pure adapter from school events to learning evidence. It decides what to record; it never reads or writes anything itself. */
export interface Mapping { competency_id: string; weight: number; max_marks?: number | null; question_ref?: string }

export type AcademicEvent =
  | { type: "homework.submitted"; student_id: string; section_id: string; assignment_id: string; on_time: boolean; score_pct?: number | null; occurred_at: string }
  | { type: "assessment.graded"; student_id: string; section_id: string; exam_schedule_id: string; marks: number; max_marks: number; occurred_at: string }
  | { type: "observation.created"; student_id: string; section_id: string; competency_id: string; descriptor_level: string; voice: "teacher" | "self" | "peer" | "parent"; occurred_at: string }
  | { type: "intervention.completed"; intervention_id: string };

export interface EvidenceDraft {
  student_id: string; section_id: string; competency_id: string; evidence_type: EvidenceType; source_id: string | null;
  score_pct: number | null; descriptor_level: string | null; reliability_weight: number; observed_at: string;
}
export type ProcessedEvent = { action: "record_evidence"; evidence: EvidenceDraft[] } | { action: "evaluate_intervention"; intervention_id: string } | { action: "ignore"; reason: string };

const VOICE_TO_TYPE = { teacher: "teacher_observation", self: "self_reflection", peer: "peer_feedback", parent: "parent_feedback" } as const;
const round2 = (n: number) => Math.round(n * 100) / 100;

export function processAcademicEvent(event: AcademicEvent, mappings: readonly Mapping[]): ProcessedEvent {
  switch (event.type) {
    case "homework.submitted": {
      // Handing work in is not evidence of understanding. Without a score there is nothing to record.
      if (event.score_pct == null) return { action: "ignore", reason: "submission has no score yet" };
      if (!mappings.length) return { action: "ignore", reason: "assignment is not mapped to a competency" };
      return { action: "record_evidence", evidence: mappings.map((m) => ({
        student_id: event.student_id, section_id: event.section_id, competency_id: m.competency_id, evidence_type: "homework", source_id: event.assignment_id,
        score_pct: event.score_pct as number, descriptor_level: null, reliability_weight: m.weight * (event.on_time ? 1 : 0.8), observed_at: event.occurred_at })) };
    }
    case "assessment.graded": {
      if (!(event.max_marks > 0) || event.marks < 0 || event.marks > event.max_marks) return { action: "ignore", reason: "marks are outside the paper's range" };
      if (!mappings.length) return { action: "ignore", reason: "exam is not mapped to a competency" };
      const pct = round2((event.marks / event.max_marks) * 100);
      return { action: "record_evidence", evidence: mappings.map((m) => ({
        student_id: event.student_id, section_id: event.section_id, competency_id: m.competency_id, evidence_type: "exam", source_id: event.exam_schedule_id,
        score_pct: pct, descriptor_level: null, reliability_weight: m.weight, observed_at: event.occurred_at })) };
    }
    case "observation.created":
      return { action: "record_evidence", evidence: [{
        student_id: event.student_id, section_id: event.section_id, competency_id: event.competency_id, evidence_type: VOICE_TO_TYPE[event.voice], source_id: null,
        score_pct: null, descriptor_level: event.descriptor_level, reliability_weight: 1, observed_at: event.occurred_at }] };
    case "intervention.completed":
      return { action: "evaluate_intervention", intervention_id: event.intervention_id };
  }
}
