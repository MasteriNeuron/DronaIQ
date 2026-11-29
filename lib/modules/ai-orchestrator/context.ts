import { call, type Rpc } from "@/lib/db/rpc";
import { allowedAudiencesForRole, type ChatbotViewerRole } from "../chatbot/rag-engine";
import type { AiContext, AiRole, Language, StudentScope } from "./types";

interface ContextRow { role: string; academic_session_id: string | null; staff_id: string | null; students: StudentScope[]; section_ids: string[]; school_name: string | null }

/**
 * Resolves the caller from the database: membership, role, the school's active session, the children a parent is linked to
 * and the sections a teacher is assigned. The browser supplies none of it; a non-member is refused (42501).
 */
export async function resolveAiContext(db: Rpc, input: { tenantId: string; userId: string; language?: Language }): Promise<AiContext> {
  const r = await call<ContextRow>(db, "ai_context", { p_tenant_id: input.tenantId, p_user_id: input.userId });
  const role = r.role as AiRole;
  return {
    tenantId: input.tenantId, userId: input.userId, role, language: input.language ?? "en", schoolName: r.school_name ?? "the school",
    academicSessionId: r.academic_session_id, staffId: r.staff_id, students: r.students ?? [], sectionIds: r.section_ids ?? [],
    audiences: allowedAudiencesForRole(role as ChatbotViewerRole),
  };
}

/** The signed-out visitor: public audience, no person, no private tools. */
export function publicContext(input: { tenantId: string; schoolName: string; language?: Language }): AiContext {
  return {
    tenantId: input.tenantId, userId: null, role: "public", language: input.language ?? "en", schoolName: input.schoolName, academicSessionId: null,
    staffId: null, students: [], sectionIds: [], audiences: allowedAudiencesForRole("public"),
  };
}

export const isOfficeRole = (role: AiRole) => role === "super_admin" || role === "principal" || role === "admin_staff";
