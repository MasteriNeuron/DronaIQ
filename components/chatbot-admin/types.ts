export const KNOWLEDGE_CATEGORIES = [
  "handbook",
  "uniform",
  "transport",
  "admissions",
  "exam_policy",
  "fee_policy",
  "holiday_notice",
  "circular",
  "general",
] as const;

export type KnowledgeCategory = (typeof KNOWLEDGE_CATEGORIES)[number];

export const KNOWLEDGE_AUDIENCES = [
  "public",
  "students_parents",
  "staff_only",
] as const;

export type KnowledgeAudience = (typeof KNOWLEDGE_AUDIENCES)[number];

export type KnowledgeStatus = "active" | "archived";

export interface SchoolKnowledgeDoc {
  id: string;
  tenant_id: string;
  title: string;
  title_hi: string | null;
  category: KnowledgeCategory;
  audience: KnowledgeAudience;
  source_storage_key: string | null;
  raw_content: string;
  content_sha256: string;
  status: KnowledgeStatus;
  expires_on: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface CreateKnowledgeDocInput {
  title: string;
  title_hi?: string | null;
  category: KnowledgeCategory;
  audience: KnowledgeAudience;
  source_storage_key?: string | null;
  raw_content: string;
  expires_on?: string | null;
}

export interface UpdateKnowledgeDocInput {
  title?: string;
  title_hi?: string | null;
  category?: KnowledgeCategory;
  audience?: KnowledgeAudience;
  source_storage_key?: string | null;
  raw_content?: string;
  status?: KnowledgeStatus;
  expires_on?: string | null;
}

export const CATEGORY_LABELS: Record<KnowledgeCategory, string> = {
  handbook: "School Handbook",
  uniform: "Uniform Guidelines",
  transport: "Transport & Routes",
  admissions: "Admissions",
  exam_policy: "Exam Policy",
  fee_policy: "Fee Policy",
  holiday_notice: "Holiday Notice",
  circular: "Circular",
  general: "General Info",
};

export interface AudienceMeta {
  value: KnowledgeAudience;
  label: string;
  shortDesc: string;
  governanceDetail: (schoolAiLabel: string) => string;
}

export const AUDIENCE_META: Record<KnowledgeAudience, AudienceMeta> = {
  public: {
    value: "public",
    label: "Public",
    shortDesc: "Visible to unauthenticated website visitors, families, and staff.",
    governanceDetail: (schoolAiLabel) =>
      `Unauthenticated website visitors, parents, students, and school staff can ask ${schoolAiLabel} questions answered from this document.`,
  },
  students_parents: {
    value: "students_parents",
    label: "Students & Parents",
    shortDesc: "Visible only after student, guardian, or staff login.",
    governanceDetail: (schoolAiLabel) =>
      `Only signed-in students, linked parents/guardians, and staff members can retrieve this document via ${schoolAiLabel}. Anonymous public visitors cannot see it.`,
  },
  staff_only: {
    value: "staff_only",
    label: "Staff Only",
    shortDesc: "Restricted strictly to teachers, office staff, and leadership.",
    governanceDetail: (schoolAiLabel) =>
      `Strictly limited to authenticated school staff and administrators asking ${schoolAiLabel}. Hidden from students, parents, and public website visitors.`,
  },
};

export type DocumentExpiryState = "none" | "valid" | "expiring_soon" | "expired";

/**
 * Evaluates calendar expiry (`YYYY-MM-DD`) against an IST `todayYmd` string cleanly without timezone drift.
 */
export function getDocumentExpiryState(
  expiresOn: string | null,
  todayYmd: string,
): DocumentExpiryState {
  if (!expiresOn || !/^\d{4}-\d{2}-\d{2}$/.test(expiresOn)) return "none";
  if (expiresOn < todayYmd) return "expired";

  const expMs = Date.parse(`${expiresOn}T00:00:00Z`);
  const todayMs = Date.parse(`${todayYmd}T00:00:00Z`);
  const diffDays = Math.round((expMs - todayMs) / 86_400_000);
  if (diffDays <= 14) return "expiring_soon";
  return "valid";
}
