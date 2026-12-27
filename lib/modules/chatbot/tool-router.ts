import type { SupabaseClient } from "@supabase/supabase-js";
import type { ChatbotViewerRole, CitationItem } from "./rag-engine";
import { istToday } from "@/lib/admin/format";

export const CHATBOT_TOOL_NAMES = [
  "get_upcoming_holidays",
  "get_recent_notices",
  "get_upcoming_unit_tests_and_exams",
  "get_student_homework",
  "get_student_timetable",
] as const;
export type ChatbotToolName = (typeof CHATBOT_TOOL_NAMES)[number];

const PUBLIC_TOOLS: readonly ChatbotToolName[] = [
  "get_upcoming_holidays",
  "get_recent_notices",
];

const FAMILY_TOOLS: readonly ChatbotToolName[] = [
  "get_upcoming_holidays",
  "get_recent_notices",
  "get_upcoming_unit_tests_and_exams",
  "get_student_homework",
  "get_student_timetable",
];

const STAFF_TOOLS: readonly ChatbotToolName[] = [
  "get_upcoming_holidays",
  "get_recent_notices",
  "get_upcoming_unit_tests_and_exams",
];

/**
 * Returns the strict tool allow-list permitted for a given caller role.
 */
export function allowedToolsForRole(role: ChatbotViewerRole): readonly ChatbotToolName[] {
  if (role === "public") return PUBLIC_TOOLS;
  if (role === "student" || role === "parent") return FAMILY_TOOLS;
  return STAFF_TOOLS;
}

export function canUseTool(toolName: ChatbotToolName, role: ChatbotViewerRole): boolean {
  return allowedToolsForRole(role).includes(toolName);
}

/**
 * Deterministic keyword intent router selecting live school tools allowed for `role`.
 */
export function selectToolsForQuestion(
  question: string,
  role: ChatbotViewerRole,
): ChatbotToolName[] {
  const q = question.toLowerCase();
  const candidates: ChatbotToolName[] = [];

  if (/\b(holiday|holidays|vacation|closed|sunday|saturday|calendar|off|chutti)\b/.test(q)) {
    candidates.push("get_upcoming_holidays");
  }
  if (/\b(notice|notices|circular|circulars|announcement|announcements|news|update)\b/.test(q)) {
    candidates.push("get_recent_notices");
  }
  if (/\b(exam|exams|test|tests|unit test|date sheet|datesheet|schedule|term)\b/.test(q)) {
    candidates.push("get_upcoming_unit_tests_and_exams");
  }
  if (/\b(homework|assignment|assignments|hw|submission|due)\b/.test(q)) {
    candidates.push("get_student_homework");
  }
  if (/\b(timetable|time table|period|periods|class timing|classes today|schedule)\b/.test(q)) {
    candidates.push("get_student_timetable");
  }

  // Enforce strict role scope boundary: disallowed tools are stripped
  return [...new Set(candidates)].filter((tool) => canUseTool(tool, role));
}

export interface StudentScopeContext {
  studentId: string;
  studentName: string;
  admissionNo: string;
  academicSessionId: string | null;
  classId: string | null;
  sectionId: string | null;
}

export interface ToolExecutionResult {
  toolsCalled: ChatbotToolName[];
  snippets: string[];
  citations: CitationItem[];
}

/**
 * Executes allow-listed live tools against tenant-scoped Supabase tables.
 * Enforces `public` isolation (only `audience = 'all'` public holidays & notices)
 * and family/student enrollment scoping.
 */
export async function executeScopedTools(params: {
  db: SupabaseClient;
  tenantId: string;
  role: ChatbotViewerRole;
  tools: readonly ChatbotToolName[];
  studentContext?: StudentScopeContext | null;
}): Promise<ToolExecutionResult> {
  const { db, tenantId, role, studentContext } = params;
  const tools = params.tools.filter((t) => canUseTool(t, role));

  const toolsCalled: ChatbotToolName[] = [];
  const snippets: string[] = [];
  const citations: CitationItem[] = [];
  const todayYmd = istToday();

  for (const tool of tools) {
    if (tool === "get_upcoming_holidays") {
      toolsCalled.push(tool);
      let query = db
        .from("school_calendar_events")
        .select("id, title, event_type, starts_on, ends_on, audience")
        .eq("tenant_id", tenantId)
        .gte("ends_on", todayYmd)
        .in("event_type", ["holiday", "restricted_holiday", "vacation"])
        .order("starts_on", { ascending: true })
        .limit(8);

      if (role === "public") {
        query = query.eq("audience", "all");
      } else if (role === "student") {
        query = query.in("audience", ["all", "students"]);
      } else if (role === "parent") {
        query = query.in("audience", ["all", "parents"]);
      }

      const { data } = await query;
      for (const row of data ?? []) {
        const excerpt = `${row.title} (${row.event_type}) from ${row.starts_on} to ${row.ends_on}`;
        snippets.push(`Upcoming Holiday: ${excerpt}`);
        citations.push({
          source_type: "calendar_event",
          source_id: row.id as string,
          title: row.title as string,
          excerpt,
        });
      }
    }

    if (tool === "get_recent_notices") {
      toolsCalled.push(tool);
      const { data } = await db
        .from("school_announcements")
        .select("id, title, body, category, audience_roles, publish_at, expires_at")
        .eq("tenant_id", tenantId)
        // drafts and scheduled items are not public yet: only published circulars may be quoted
        .eq("status", "published")
        .lte("publish_at", new Date().toISOString())
        .order("publish_at", { ascending: false })
        .limit(12);

      const nowIso = new Date().toISOString();
      for (const row of data ?? []) {
        if (row.expires_at && String(row.expires_at) < nowIso) continue;
        const aud = (row.audience_roles as string[]) ?? ["all"];

        if (role === "public" && !aud.includes("all")) continue;
        if ((role === "student" || role === "parent") && !aud.includes("all") && !aud.includes(role)) {
          continue;
        }

        const bodyText = String(row.body ?? "");
        const excerpt = bodyText.length > 200 ? `${bodyText.slice(0, 197)}...` : bodyText;
        snippets.push(`Notice (${row.title}): ${excerpt}`);
        citations.push({
          source_type: "announcement",
          source_id: row.id as string,
          title: row.title as string,
          excerpt,
        });
      }
    }

    if (tool === "get_upcoming_unit_tests_and_exams") {
      toolsCalled.push(tool);
      let termQuery = db
        .from("exam_terms")
        .select("id, name, term_code, starts_on, ends_on, status")
        .eq("tenant_id", tenantId)
        .in("status", ["scheduled", "marks_entry", "published", "locked"])
        .order("starts_on", { ascending: true })
        .limit(5);

      if (studentContext?.academicSessionId) {
        termQuery = termQuery.eq("academic_session_id", studentContext.academicSessionId);
      }

      const { data: terms } = await termQuery;
      for (const t of terms ?? []) {
        const excerpt = `${t.name} (${t.term_code}) ${t.starts_on ?? "TBD"} to ${t.ends_on ?? "TBD"} [${t.status}]`;
        snippets.push(`Exam Term: ${excerpt}`);
        citations.push({
          source_type: "exam_term",
          source_id: t.id as string,
          title: t.name as string,
          excerpt,
        });
      }

      if (studentContext?.classId && terms && terms.length > 0) {
        const termIds = terms.map((t) => t.id as string);
        const { data: schedules } = await db
          .from("exam_schedules")
          .select("id, exam_date, start_time, max_theory_marks, max_internal_marks, subjects(name)")
          .eq("tenant_id", tenantId)
          .eq("class_id", studentContext.classId)
          .in("exam_term_id", termIds)
          .order("exam_date", { ascending: true })
          .limit(10);

        for (const s of schedules ?? []) {
          const subj = (s.subjects as { name?: string } | null)?.name ?? "Subject";
          const excerpt = `${subj} exam on ${s.exam_date ?? "TBD"} at ${s.start_time ?? "TBD"}`;
          snippets.push(`Exam Schedule (${studentContext.studentName}): ${excerpt}`);
          citations.push({
            source_type: "exam_schedule",
            source_id: s.id as string,
            title: `${subj} Exam`,
            excerpt,
          });
        }
      }
    }

    if (tool === "get_student_homework" && studentContext?.sectionId) {
      toolsCalled.push(tool);
      const { data: homeworks } = await db
        .from("homework_assignments")
        .select("id, title, due_at, status, subjects(name)")
        .eq("tenant_id", tenantId)
        .eq("section_id", studentContext.sectionId)
        .in("status", ["published", "closed"])
        .order("due_at", { ascending: true })
        .limit(8);

      for (const hw of homeworks ?? []) {
        const subj = (hw.subjects as { name?: string } | null)?.name ?? "Subject";
        const excerpt = `${subj}: ${hw.title} (Due ${String(hw.due_at).slice(0, 10)})`;
        snippets.push(`Homework (${studentContext.studentName}): ${excerpt}`);
        citations.push({
          source_type: "homework",
          source_id: hw.id as string,
          title: hw.title as string,
          excerpt,
        });
      }
    }

    if (tool === "get_student_timetable" && studentContext?.sectionId) {
      toolsCalled.push(tool);
      const { data: slots } = await db
        .from("timetable_slots")
        .select("id, day_of_week, period_no, room_label, subjects(name)")
        .eq("tenant_id", tenantId)
        .eq("section_id", studentContext.sectionId)
        .eq("is_active", true)
        .order("day_of_week", { ascending: true })
        .order("period_no", { ascending: true })
        .limit(20);

      for (const sl of slots ?? []) {
        const subj = (sl.subjects as { name?: string } | null)?.name ?? "Class";
        const excerpt = `Day ${sl.day_of_week} Period ${sl.period_no}: ${subj}${sl.room_label ? ` (${sl.room_label})` : ""}`;
        snippets.push(`Timetable (${studentContext.studentName}): ${excerpt}`);
        citations.push({
          source_type: "timetable_slot",
          source_id: sl.id as string,
          title: `${subj} (P${sl.period_no})`,
          excerpt,
        });
      }
    }
  }

  return { toolsCalled, snippets, citations };
}
