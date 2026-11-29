import { PortalApiError, portalFetchJson } from "@/lib/portal/api";
import type {
  ChatbotAnswerState,
  ChatbotAskResponse,
  ChatbotCitation,
  ChatbotLanguage,
  ChatbotRole,
  ChatbotScope,
  ChatbotSessionDetailResponse,
  ChatbotSessionRecord,
  SuggestedPromptItem,
} from "./types";

const ADMIN_ESCALATION_RE =
  /\b(waiver|waive|refund|transfer certificate|\btc\b|bonafide|admission status|enrol|complaint|grievance|disciplinary|suspended|link account|password|fee concession|discount|concession|correction|update mobile|update phone|contact the school office)\b/i;

export function normalizeChatbotRole(role?: string | null, scope: ChatbotScope = "authenticated"): ChatbotRole {
  if (scope === "public") return "public";
  const r = role?.trim().toLowerCase() ?? "";
  if (r === "principal" || r === "super_admin" || r === "admin_staff" || r === "trustee") {
    return "principal";
  }
  if (r === "teacher") return "teacher";
  if (r === "student") return "student";
  if (r === "parent") return "parent";
  return "public";
}

export function classifyAnswerState(params: {
  question: string;
  answer: string;
  grounded: boolean | null | undefined;
  citations?: readonly ChatbotCitation[];
  toolsCalled?: readonly string[];
}): ChatbotAnswerState {
  if (!params.grounded) {
    if (ADMIN_ESCALATION_RE.test(params.question) || ADMIN_ESCALATION_RE.test(params.answer)) {
      return "human_admin_needed";
    }
    return "unavailable";
  }

  const citations = params.citations ?? [];
  const tools = params.toolsCalled ?? [];
  const onlyDocs =
    citations.length > 0 &&
    citations.every((c) => c.source_type === "knowledge_doc") &&
    tools.length === 0;

  return onlyDocs ? "school_docs" : "verified_cited";
}

export function formatCitationSourceType(sourceType: string): string {
  switch (sourceType) {
    case "knowledge_doc":
      return "School Document";
    case "calendar_event":
      return "School Calendar";
    case "announcement":
      return "School Circular";
    case "exam_schedule":
      return "Exam Schedule";
    case "homework":
      return "Homework";
    case "timetable":
    case "timetable_slot":
      return "Timetable";
    case "exam_term":
      return "Exam Term";
    default:
      return sourceType.replace(/_/g, " ");
  }
}

export const SUGGESTED_PROMPTS: Record<ChatbotLanguage, Record<ChatbotRole, readonly SuggestedPromptItem[]>> = {
  en: {
    principal: [
      { id: "p-perf", label: "School performance", question: "Summarize recent school notices, upcoming exams, and key academic updates." },
      { id: "p-approvals", label: "Pending approvals", question: "Which approvals or school office workflows require principal review?" },
      { id: "p-att", label: "Attendance & calendar", question: "What are the upcoming school holidays and working-day updates?" },
      { id: "p-pol", label: "School policies", question: "What are the current school policies in the official handbook?" },
    ],
    teacher: [
      { id: "t-tt", label: "Today's timetable", question: "What upcoming holidays or schedule updates apply to classes this week?" },
      { id: "t-hw", label: "Homework policy", question: "What are the school guidelines for homework and exam schedules?" },
      { id: "t-hol", label: "Upcoming holidays", question: "List upcoming school holidays and closed dates." },
      { id: "t-circ", label: "School circulars", question: "What are the most recent school circulars and announcements?" },
    ],
    student: [
      { id: "s-hw", label: "My homework", question: "What homework assignments are due soon for my class?" },
      { id: "s-exam", label: "Examinations", question: "When are my upcoming unit tests and examinations?" },
      { id: "s-tt", label: "My timetable", question: "Show my class timetable for today." },
      { id: "s-help", label: "Syllabus & rules", question: "What exam policies and syllabus guidelines are in the school handbook?" },
    ],
    parent: [
      { id: "pa-att", label: "Child's attendance", question: "What are the school attendance rules and upcoming holidays for my child?" },
      { id: "pa-hw", label: "Child's homework", question: "What homework is currently due for my child?" },
      { id: "pa-fee", label: "Fee information", question: "What does the school fee policy say about due dates and payments?" },
      { id: "pa-rc", label: "Exams & report cards", question: "When are upcoming exams and report card schedules for my child?" },
    ],
    public: [
      { id: "pub-adm", label: "Admissions", question: "What is the admission process and eligibility for this school?" },
      { id: "pub-fac", label: "School facilities", question: "What campus facilities and transport options are available?" },
      { id: "pub-hol", label: "Holidays", question: "What are the upcoming public holidays at the school?" },
      { id: "pub-pol", label: "Admission policies", question: "What documents and policies apply to new admissions?" },
    ],
  },
  hi: {
    principal: [
      { id: "p-perf-hi", label: "विद्यालय अपडेट", question: "हाल के विद्यालय परिपत्र, आगामी परीक्षाएँ और मुख्य शैक्षणिक सूचनाएँ बताएं।" },
      { id: "p-approvals-hi", label: "लंबित स्वीकृतियाँ", question: "प्रधानाचार्य स्तर पर कौन से प्रशासनिक नियम और स्वीकृति प्रक्रियाएँ लागू हैं?" },
      { id: "p-att-hi", label: "उपस्थिति व अवकाश", question: "आगामी विद्यालय अवकाश और कैलेंडर अपडेट क्या हैं?" },
      { id: "p-pol-hi", label: "विद्यालय नीतियाँ", question: "विद्यालय पुस्तिका में मुख्य नियम और नीतियाँ क्या हैं?" },
    ],
    teacher: [
      { id: "t-tt-hi", label: "समय-सारणी व कैलेंडर", question: "इस सप्ताह की कक्षाओं और आगामी अवकाश की जानकारी क्या है?" },
      { id: "t-hw-hi", label: "गृहकार्य व परीक्षा", question: "गृहकार्य और परीक्षा अनुसूची से संबंधित विद्यालय दिशानिर्देश क्या हैं?" },
      { id: "t-hol-hi", label: "आगामी अवकाश", question: "विद्यालय की आगामी छुट्टियों की सूची बताएं।" },
      { id: "t-circ-hi", label: "विद्यालय परिपत्र", question: "नवीनतम विद्यालय सूचनाएँ और परिपत्र क्या हैं?" },
    ],
    student: [
      { id: "s-hw-hi", label: "मेरा गृहकार्य", question: "मेरी कक्षा के लिए कौन से गृहकार्य जल्द जमा करने हैं?" },
      { id: "s-exam-hi", label: "परीक्षाएँ", question: "मेरी आगामी यूनिट टेस्ट और परीक्षाएँ कब हैं?" },
      { id: "s-tt-hi", label: "मेरा टाइमटेबल", question: "आज की मेरी कक्षा समय-सारणी दिखाएं।" },
      { id: "s-help-hi", label: "पाठ्यक्रम व नियम", question: "विद्यालय पुस्तिका में परीक्षा नियम और दिशानिर्देश क्या हैं?" },
    ],
    parent: [
      { id: "pa-att-hi", label: "उपस्थिति व छुट्टियाँ", question: "मेरे बच्चे के लिए विद्यालय उपस्थिति नियम और आगामी छुट्टियाँ क्या हैं?" },
      { id: "pa-hw-hi", label: "बच्चे का गृहकार्य", question: "मेरे बच्चे के लिए वर्तमान में कौन सा गृहकार्य बाकी है?" },
      { id: "pa-fee-hi", label: "शुल्क जानकारी", question: "विद्यालय शुल्क नीति और भुगतान की तिथियाँ क्या हैं?" },
      { id: "pa-rc-hi", label: "परीक्षा व रिपोर्ट कार्ड", question: "मेरे बच्चे की आगामी परीक्षाएँ और रिपोर्ट कार्ड जानकारी क्या है?" },
    ],
    public: [
      { id: "pub-adm-hi", label: "प्रवेश प्रक्रिया", question: "इस विद्यालय में प्रवेश की प्रक्रिया और पात्रता क्या है?" },
      { id: "pub-fac-hi", label: "विद्यालय सुविधाएँ", question: "विद्यालय में कौन सी परिसर और परिवहन सुविधाएँ उपलब्ध हैं?" },
      { id: "pub-hol-hi", label: "अवकाश", question: "विद्यालय की आगामी सार्वजनिक छुट्टियाँ कौन सी हैं?" },
      { id: "pub-pol-hi", label: "प्रवेश नीतियाँ", question: "नए प्रवेश के लिए कौन से दस्तावेज़ और नियम आवश्यक हैं?" },
    ],
  },
};

export async function askSchoolChatbot(params: {
  scope: ChatbotScope;
  question: string;
  language: ChatbotLanguage;
  sessionId?: string;
  tenantSlug?: string;
  studentId?: string;
  signal?: AbortSignal;
}): Promise<ChatbotAskResponse> {
  if (params.scope === "public") {
    if (!params.tenantSlug?.trim()) {
      throw new PortalApiError(
        "server",
        400,
        "tenant_slug_required",
        "School identifier is required to query public school information.",
      );
    }

    return portalFetchJson<ChatbotAskResponse>("/api/v1/chatbot/public/ask", {
      method: "POST",
      signal: params.signal,
      body: {
        tenant_slug: params.tenantSlug.trim(),
        ...(params.sessionId ? { session_id: params.sessionId } : {}),
        question: params.question.trim(),
        language: params.language,
      },
    });
  }

  return portalFetchJson<ChatbotAskResponse>("/api/v1/chatbot/ask", {
    method: "POST",
    signal: params.signal,
    body: {
      ...(params.sessionId ? { session_id: params.sessionId } : {}),
      question: params.question.trim(),
      language: params.language,
      ...(params.studentId ? { student_id: params.studentId } : {}),
    },
  });
}

/** Rates a signed-in answer. "cleared" removes the person's earlier rating. */
export async function sendChatbotFeedback(params: {
  messageId: string;
  rating: "helpful" | "not_helpful" | "cleared";
  signal?: AbortSignal;
}): Promise<{ message_id: string; rating: string | null }> {
  return portalFetchJson<{ message_id: string; rating: string | null }>("/api/v1/chatbot/feedback", {
    method: "POST",
    signal: params.signal,
    body: { message_id: params.messageId, rating: params.rating },
  });
}

export async function fetchChatbotSessions(
  signal?: AbortSignal,
): Promise<ChatbotSessionRecord[]> {
  const res = await portalFetchJson<{ items: ChatbotSessionRecord[] }>(
    "/api/v1/chatbot/sessions",
    { signal },
  );
  return res.items ?? [];
}

export async function fetchChatbotSessionDetail(
  sessionId: string,
  signal?: AbortSignal,
): Promise<ChatbotSessionDetailResponse> {
  return portalFetchJson<ChatbotSessionDetailResponse>(
    `/api/v1/chatbot/sessions/${encodeURIComponent(sessionId)}`,
    { signal },
  );
}
