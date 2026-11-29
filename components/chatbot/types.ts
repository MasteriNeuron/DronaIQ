export type ChatbotLanguage = "en" | "hi";

export type ChatbotScope = "authenticated" | "public";

export type ChatbotRole = "principal" | "teacher" | "student" | "parent" | "public";

export type ChatbotPresentationMode = "floating" | "mobile" | "expanded";

export type ChatbotAnswerState =
  | "verified_cited"
  | "school_docs"
  | "unavailable"
  | "human_admin_needed"
  | "permission_denied";

export interface ChatbotCitation {
  source_type: string;
  source_id: string;
  title: string;
  excerpt: string;
}

export interface ChatbotAskResponse {
  session_id: string;
  answer: string;
  citations: ChatbotCitation[];
  tools_called?: string[];
  grounded: boolean;
  /** Present for signed-in answers; lets the person rate the answer. Public-site answers have none. */
  message_id?: string;
}

export interface ChatbotSessionRecord {
  id: string;
  tenant_id: string;
  scope: "authenticated_portal" | "public_website" | string;
  user_id: string | null;
  user_role: string | null;
  language: ChatbotLanguage | string;
  created_at: string;
  last_active_at: string;
}

export interface ChatbotMessageRecord {
  id: string;
  session_id: string;
  role: "user" | "assistant";
  content: string;
  citations_json?: ChatbotCitation[] | null;
  tools_called_json?: string[] | null;
  provider_used?: string | null;
  grounded?: boolean | null;
  created_at: string;
}

export interface ChatbotSessionDetailResponse {
  session: ChatbotSessionRecord;
  messages: ChatbotMessageRecord[];
}

export interface ChatbotActiveChildContext {
  studentId: string;
  name: string;
  classLabel?: string | null;
  section?: string | null;
}

export interface ChatbotTeacherSectionContext {
  sectionId: string;
  label: string;
}

export interface ChatbotThreadMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAtIso: string;
  answerState?: ChatbotAnswerState;
  citations?: ChatbotCitation[];
  toolsCalled?: string[];
  grounded?: boolean;
  errorStatus?: 401 | 403 | number;
  feedback?: "helpful" | "not_helpful" | null;
  /** The stored assistant message id (what feedback is recorded against). Client-only ids have none. */
  serverMessageId?: string;
}

export interface SuggestedPromptItem {
  id: string;
  label: string;
  question: string;
}
