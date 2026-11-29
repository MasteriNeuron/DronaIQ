import type { Role } from "@/lib/auth/rbac";
import type { KnowledgeAudience } from "../chatbot/schemas";

export const AGENT_KEYS = [
  "principal_intelligence", "teacher_assistant", "student_tutor", "parent_concierge",
  "admissions_public", "finance_intelligence", "operations_coordinator", "compliance_reviewer",
] as const;
export type AgentKey = (typeof AGENT_KEYS)[number];

export type AiRole = Role | "public";
export type Language = "en" | "hi";

export interface StudentScope { id: string; name: string; class_id: string | null; section_id: string | null; academic_session_id: string | null }

/** Who is asking and what they may reach. Always resolved on the server; nothing here comes from the browser. */
export interface AiContext {
  tenantId: string;
  userId: string | null;
  role: AiRole;
  language: Language;
  schoolName: string;
  academicSessionId: string | null;
  staffId: string | null;
  students: StudentScope[];
  sectionIds: string[];
  audiences: readonly KnowledgeAudience[];
}

export interface Citation { source_type: string; source_id: string; title: string; excerpt: string; as_of?: string }

export const TASK_STATUSES = ["created", "planning", "running", "awaiting_approval", "completed", "failed", "cancelled", "expired"] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const PROPOSAL_TYPES = ["executive_brief", "circular_draft", "parent_reply_draft", "substitution_plan"] as const;
export type ProposalType = (typeof PROPOSAL_TYPES)[number];

export type Row = Record<string, unknown>;
