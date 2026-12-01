"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import {
  Bot,
  History,
  Maximize2,
  MessageSquarePlus,
  Minimize2,
  SendHorizontal,
  Sparkles,
  UserCheck,
  X,
} from "lucide-react";
import { PortalApiError } from "@/lib/portal/api";
import { formatIstDateTime } from "@/lib/portal/format";
import {
  SUGGESTED_PROMPTS,
  askSchoolChatbot,
  sendChatbotFeedback,
  classifyAnswerState,
  fetchChatbotSessionDetail,
  fetchChatbotSessions,
  normalizeChatbotRole,
} from "./api";
import { ChatbotMessageCard } from "./ChatbotMessageCard";
import type {
  ChatbotActiveChildContext,
  ChatbotLanguage,
  ChatbotPresentationMode,
  ChatbotScope,
  ChatbotSessionRecord,
  ChatbotTeacherSectionContext,
  ChatbotThreadMessage,
} from "./types";

export interface SchoolChatbotCompanionProps {
  /** Authoritative institution name; falls back neutrally to `"School AI Assistant"` when omitted. */
  schoolName?: string | null;
  /** Tenant slug required when `scope === "public"`. */
  tenantSlug?: string | null;
  /** Caller role (`"principal" | "teacher" | "student" | "parent" | ...`) or `"public"`. */
  role?: string | null;
  /** `"authenticated"` uses `/api/v1/chatbot/ask`; `"public"` uses `/api/v1/chatbot/public/ask`. */
  scope?: ChatbotScope;
  /** Initial visual presentation mode (`"floating"` desktop/mobile drawer, `"mobile"`, or `"expanded"`). */
  defaultMode?: ChatbotPresentationMode;
  /** Active child selected in Parent Portal (sends verified `student_id` to `/api/v1/chatbot/ask`). */
  activeChild?: ChatbotActiveChildContext | null;
  /** Verified assigned sections when mounted inside Teacher Workspace. */
  assignedSections?: readonly ChatbotTeacherSectionContext[];
  /** Optional callback when a session is created or updated. */
  onSessionChange?: (sessionId: string) => void;
  /** Render inline instead of floating launcher (used automatically in `mode="expanded"` or when `inline` is true). */
  inline?: boolean;
  className?: string;
}

function makeMessageId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `msg-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function SchoolChatbotCompanion({
  schoolName,
  tenantSlug,
  role,
  scope = "authenticated",
  defaultMode = "floating",
  activeChild = null,
  assignedSections = [],
  onSessionChange,
  inline = false,
  className = "",
}: SchoolChatbotCompanionProps) {
  const [mode, setMode] = useState<ChatbotPresentationMode>(defaultMode);
  const [isOpen, setIsOpen] = useState(inline || defaultMode === "expanded");
  const [language, setLanguage] = useState<ChatbotLanguage>("en");
  const [sessionId, setSessionId] = useState<string | undefined>(undefined);
  const [messages, setMessages] = useState<ChatbotThreadMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [inputHint, setInputHint] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  const [sessions, setSessions] = useState<ChatbotSessionRecord[]>([]);
  const [loadingSessions, setLoadingSessions] = useState(false);
  const [sessionsError, setSessionsError] = useState<string | null>(null);
  const [showMobileHistory, setShowMobileHistory] = useState(false);

  const askAbortRef = useRef<AbortController | null>(null);
  const historyAbortRef = useRef<AbortController | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const launcherRef = useRef<HTMLButtonElement>(null);
  const activeStudentId = activeChild?.studentId ?? null;
  const threadEndRef = useRef<HTMLDivElement>(null);

  const normalizedRole = normalizeChatbotRole(role, scope);
  const resolvedSchoolTitle = schoolName?.trim()
    ? `${schoolName.trim()} AI`
    : "School AI Assistant";

  const prompts = SUGGESTED_PROMPTS[language][normalizedRole];
  const publicMissingSlug = scope === "public" && !tenantSlug?.trim();

  useEffect(() => {
    threadEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages.length, sending]);

  useEffect(() => {
    return () => {
      askAbortRef.current?.abort();
      historyAbortRef.current?.abort();
    };
  }, []);

  // A conversation is about one child. When the parent switches children the old thread (and its server session) must not carry over.
  const previousStudentRef = useRef<string | null>(activeStudentId);
  useEffect(() => {
    if (previousStudentRef.current === activeStudentId) return;
    previousStudentRef.current = activeStudentId;
    askAbortRef.current?.abort();
    historyAbortRef.current?.abort();
    setSessionId(undefined);
    setMessages([]);
    setDraft("");
    setSending(false);
    setInputHint(
      activeStudentId
        ? "Started a new conversation for the selected child."
        : null,
    );
  }, [activeStudentId]);

  // Floating panel: Escape closes it and focus goes to the input on open.
  useEffect(() => {
    if (!isOpen || inline || mode === "expanded") return;
    inputRef.current?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setIsOpen(false);
        window.setTimeout(() => launcherRef.current?.focus(), 0);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, inline, mode]);

  // the phone dock's "Ask the school AI" opens the companion (its floating button is hidden on phones, where the dock is)
  useEffect(() => {
    if (inline) return;
    const openIt = () => setIsOpen(true);
    window.addEventListener("school-ai:open", openIt);
    return () => window.removeEventListener("school-ai:open", openIt);
  }, [inline]);

  const loadSessionsList = useCallback(async () => {
    if (scope !== "authenticated") return;
    historyAbortRef.current?.abort();
    const controller = new AbortController();
    historyAbortRef.current = controller;
    setLoadingSessions(true);
    setSessionsError(null);
    try {
      const items = await fetchChatbotSessions(controller.signal);
      if (!controller.signal.aborted) setSessions(items);
    } catch (err) {
      if (controller.signal.aborted || (err instanceof DOMException && err.name === "AbortError")) return;
      setSessionsError(
        err instanceof Error ? err.message : "Could not load past AI sessions.",
      );
    } finally {
      if (!controller.signal.aborted) setLoadingSessions(false);
    }
  }, [scope]);

  useEffect(() => {
    if (mode === "expanded" && scope === "authenticated" && isOpen) {
      void loadSessionsList();
    }
  }, [isOpen, loadSessionsList, mode, scope]);

  const handleOpenSession = async (targetSessionId: string) => {
    if (scope !== "authenticated") return;
    askAbortRef.current?.abort();
    historyAbortRef.current?.abort();
    const controller = new AbortController();
    historyAbortRef.current = controller;
    setSending(true);
    setInputHint(null);
    try {
      const detail = await fetchChatbotSessionDetail(targetSessionId, controller.signal);
      if (controller.signal.aborted) return;
      setSessionId(detail.session.id);
      if (detail.session.language === "en" || detail.session.language === "hi") {
        setLanguage(detail.session.language);
      }

      const mapped: ChatbotThreadMessage[] = [];
      let lastQuestion = "";
      for (const m of detail.messages) {
        if (m.role === "user") {
          lastQuestion = m.content;
          mapped.push({
            id: m.id,
            role: "user",
            content: m.content,
            createdAtIso: m.created_at,
          });
        } else {
          const citations = m.citations_json ?? [];
          const toolsCalled = m.tools_called_json ?? [];
          mapped.push({
            id: m.id,
            role: "assistant",
            content: m.content,
            createdAtIso: m.created_at,
            citations,
            toolsCalled,
            grounded: Boolean(m.grounded),
            answerState: classifyAnswerState({
              question: lastQuestion,
              answer: m.content,
              grounded: m.grounded,
              citations,
              toolsCalled,
            }),
            feedback: null,
            serverMessageId: m.id,
          });
        }
      }
      setMessages(mapped);
      setShowMobileHistory(false);
      onSessionChange?.(detail.session.id);
    } catch (err) {
      if (controller.signal.aborted || (err instanceof DOMException && err.name === "AbortError")) return;
      const msg =
        err instanceof PortalApiError && (err.status === 401 || err.status === 403)
          ? err.message
          : "Unable to open selected session.";
      setInputHint(msg);
    } finally {
      if (!controller.signal.aborted) setSending(false);
    }
  };

  const handleStartNewConversation = () => {
    askAbortRef.current?.abort();
    historyAbortRef.current?.abort();
    setSessionId(undefined);
    setMessages([]);
    setInputHint(null);
    setSending(false);
  };

  const submitQuestion = async (rawQuestion: string) => {
    const trimmed = rawQuestion.trim();
    if (trimmed.length < 2) {
      setInputHint(
        language === "hi"
          ? "कृपया कम से कम 2 अक्षर लिखें।"
          : "Please enter at least 2 characters.",
      );
      return;
    }

    if (publicMissingSlug) {
      setInputHint("School context is required for public school information queries.");
      return;
    }

    setInputHint(null);
    setDraft("");

    const userMsg: ChatbotThreadMessage = {
      id: makeMessageId(),
      role: "user",
      content: trimmed,
      createdAtIso: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, userMsg]);

    askAbortRef.current?.abort();
    const controller = new AbortController();
    askAbortRef.current = controller;
    setSending(true);

    try {
      const res = await askSchoolChatbot({
        scope,
        question: trimmed,
        language,
        sessionId,
        tenantSlug: tenantSlug ?? undefined,
        studentId: normalizedRole === "parent" ? activeChild?.studentId : undefined,
        signal: controller.signal,
      });

      if (controller.signal.aborted) return;

      setSessionId(res.session_id);
      onSessionChange?.(res.session_id);

      const citations = res.citations ?? [];
      const toolsCalled = res.tools_called ?? [];

      const assistantMsg: ChatbotThreadMessage = {
        id: makeMessageId(),
        role: "assistant",
        content: res.answer,
        createdAtIso: new Date().toISOString(),
        citations,
        toolsCalled,
        grounded: res.grounded,
        answerState: classifyAnswerState({
          question: trimmed,
          answer: res.answer,
          grounded: res.grounded,
          citations,
          toolsCalled,
        }),
        feedback: null,
        serverMessageId: res.message_id,
      };
      setMessages((prev) => [...prev, assistantMsg]);

      if (mode === "expanded" && scope === "authenticated") {
        void loadSessionsList();
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;

      const isPermissionError =
        err instanceof PortalApiError && (err.status === 401 || err.status === 403);

      const content =
        err instanceof PortalApiError
          ? err.message
          : "Unable to reach the school assistant right now. Please try again.";

      setMessages((prev) => [
        ...prev,
        {
          id: makeMessageId(),
          role: "assistant",
          content,
          createdAtIso: new Date().toISOString(),
          answerState: isPermissionError ? "permission_denied" : "unavailable",
          errorStatus: err instanceof PortalApiError ? err.status : undefined,
          feedback: null,
        },
      ]);
    } finally {
      if (!controller.signal.aborted) {
        setSending(false);
      }
    }
  };

  const handleFormSubmit = (e: FormEvent) => {
    e.preventDefault();
    void submitQuestion(draft);
  };

  const handleFeedback = (messageId: string, feedback: "helpful" | "not_helpful") => {
    const target = messages.find((m) => m.id === messageId);
    if (!target) return;
    const next = target.feedback === feedback ? null : feedback;
    setMessages((prev) => prev.map((m) => (m.id === messageId ? { ...m, feedback: next } : m)));
    // Signed-in answers are rated on the server. Public-site answers, and any failure, keep the choice on screen only.
    if (scope !== "authenticated" || !target.serverMessageId) return;
    void sendChatbotFeedback({ messageId: target.serverMessageId, rating: next ?? "cleared" }).catch(() => undefined);
  };

  const isExpanded = mode === "expanded";
  const isMobileForced = mode === "mobile";

  const panelFrameCls = inline || isExpanded
    ? "flex h-[680px] max-h-[85dvh] w-full flex-col overflow-hidden rounded-[22px] border border-[#E4E8F1] bg-white shadow-sm"
    : isMobileForced
      ? "fixed inset-2 z-50 flex flex-col overflow-hidden rounded-[22px] border border-[#E4E8F1] bg-white shadow-2xl"
      : "fixed inset-2 z-50 flex flex-col overflow-hidden rounded-[22px] border border-[#E4E8F1] bg-white shadow-2xl sm:inset-auto sm:right-5 sm:bottom-5 sm:h-[620px] sm:max-h-[calc(100dvh-2.5rem)] sm:w-[460px] sm:max-w-[calc(100vw-2.5rem)]";

  if (!isOpen && !inline) {
    return (
      <div className={`fixed right-4 bottom-4 z-40 max-lg:hidden sm:right-6 sm:bottom-6 ${className}`}>
        <button
          ref={launcherRef}
          type="button"
          onClick={() => setIsOpen(true)}
          aria-label={`Open ${resolvedSchoolTitle}`}
          className="inline-flex items-center gap-2.5 rounded-full bg-[#1648C7] px-4 py-3 text-sm font-semibold text-white shadow-lg transition hover:bg-[#2563D9] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1648C7]"
        >
          <span className="flex h-7 w-7 items-center justify-center rounded-full bg-white/15">
            <Bot className="h-4 w-4 text-[#42BDE8]" aria-hidden="true" />
          </span>
          <span>{resolvedSchoolTitle}</span>
        </button>
      </div>
    );
  }

  return (
    <section
      aria-label={resolvedSchoolTitle}
      className={`${panelFrameCls} ${className}`}
    >
      {/* School-branded Header */}
      <header className="shrink-0 bg-[#1648C7] px-4 py-3.5 text-white">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/15">
              <Sparkles className="h-4 w-4 text-[#42BDE8]" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="truncate font-sans text-sm font-bold tracking-tight text-white">
                  {resolvedSchoolTitle}
                </h2>
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium ${
                    publicMissingSlug
                      ? "bg-[#FFF3E8] text-[#92600A]"
                      : "bg-white/15 text-[#E7F6FC]"
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      publicMissingSlug ? "bg-[#F59A3A]" : "bg-[#42BDE8]"
                    }`}
                    aria-hidden="true"
                  />
                  <span>{publicMissingSlug ? "Setup needed" : scope === "public" ? "Public" : "Scoped"}</span>
                </span>
              </div>
              <p className="truncate text-[11px] text-[#D8E3FB]">
                {language === "hi"
                  ? "सत्यापित विद्यालय सूचना सहायक"
                  : "School information assistant"}
              </p>
            </div>
          </div>

          {/* Language Toggle & Presentation Mode Controls */}
          <div className="flex shrink-0 items-center gap-1.5">
            <div
              role="group"
              aria-label="Response language"
              className="inline-flex rounded-lg bg-[#123FAE] p-0.5 text-[11px] font-semibold"
            >
              <button
                type="button"
                onClick={() => setLanguage("en")}
                aria-pressed={language === "en"}
                className={`rounded-md px-2 py-1 transition ${
                  language === "en" ? "bg-white text-[#1648C7]" : "text-[#D8E3FB] hover:text-white"
                }`}
              >
                EN
              </button>
              <button
                type="button"
                onClick={() => setLanguage("hi")}
                aria-pressed={language === "hi"}
                className={`rounded-md px-2 py-1 transition ${
                  language === "hi" ? "bg-white text-[#1648C7]" : "text-[#D8E3FB] hover:text-white"
                }`}
              >
                हिन्दी
              </button>
            </div>

            {isExpanded && scope === "authenticated" ? (
              <button
                type="button"
                onClick={() => setShowMobileHistory((v) => !v)}
                aria-label="Toggle session history"
                aria-expanded={showMobileHistory}
                className="rounded-lg p-1.5 text-[#D8E3FB] transition hover:bg-white/10 hover:text-white lg:hidden"
              >
                <History className="h-4 w-4" aria-hidden="true" />
              </button>
            ) : null}

            <button
              type="button"
              onClick={handleStartNewConversation}
              title="New conversation"
              aria-label="Start new conversation"
              className="rounded-lg p-1.5 text-[#D8E3FB] transition hover:bg-white/10 hover:text-white"
            >
              <MessageSquarePlus className="h-4 w-4" aria-hidden="true" />
            </button>

            {!inline ? (
              <>
                <button
                  type="button"
                  onClick={() => setMode((m) => (m === "expanded" ? "floating" : "expanded"))}
                  aria-label={isExpanded ? "Collapse assistant" : "Expand to AI workspace"}
                  className="hidden rounded-lg p-1.5 text-[#D8E3FB] transition hover:bg-white/10 hover:text-white sm:inline-flex"
                >
                  {isExpanded ? (
                    <Minimize2 className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Maximize2 className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setIsOpen(false)}
                  aria-label="Close assistant"
                  className="rounded-lg p-1.5 text-[#D8E3FB] transition hover:bg-white/10 hover:text-white"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </>
            ) : null}
          </div>
        </div>

        {/* Context Bar: Active Child (Parent) or Assigned Sections (Teacher) */}
        {normalizedRole === "parent" && activeChild ? (
          <div className="mt-2.5 flex flex-wrap items-center gap-2 rounded-xl bg-[#123FAE]/75 px-3 py-1.5 text-xs text-[#E7F6FC]">
            <UserCheck className="h-3.5 w-3.5 shrink-0 text-[#42BDE8]" aria-hidden="true" />
            <span className="truncate">
              Asking about <strong className="font-semibold text-white">{activeChild.name}</strong>
              {activeChild.classLabel || activeChild.section
                ? ` · ${[activeChild.classLabel, activeChild.section].filter(Boolean).join(" ")}`
                : ""}
            </span>
          </div>
        ) : null}

        {normalizedRole === "teacher" && assignedSections.length > 0 ? (
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5 rounded-xl bg-[#123FAE]/75 px-3 py-1.5 text-[11px] text-[#E7F6FC]">
            <span className="font-medium text-[#42BDE8]">Sections:</span>
            <span className="truncate">
              {assignedSections.map((s) => s.label).join(", ")}
            </span>
          </div>
        ) : null}
      </header>

      {/* Main Content Area (Expanded Workspace optionally adds Session History sidebar) */}
      <div className="flex min-h-0 flex-1 bg-white">
        {isExpanded && scope === "authenticated" ? (
          <aside
            aria-label="Past AI conversations"
            className={`${
              showMobileHistory ? "block" : "hidden"
            } w-64 shrink-0 overflow-y-auto border-r border-[#E4E8F1] bg-[#F5F6FA] p-3 lg:block`}
          >
            <div className="mb-2 flex items-center justify-between px-1">
              <span className="text-[11px] font-semibold tracking-wider text-[#64748B] uppercase">
                Recent Sessions
              </span>
              <button
                type="button"
                onClick={() => void loadSessionsList()}
                className="text-[11px] font-medium text-[#2563D9] hover:underline"
              >
                Reload
              </button>
            </div>

            {loadingSessions ? (
              <p className="px-2 py-4 text-xs text-[#64748B]">Loading sessions...</p>
            ) : sessionsError ? (
              <p className="rounded-xl border border-[#E4E8F1] bg-white p-2.5 text-xs text-[#64748B]">
                {sessionsError}
              </p>
            ) : sessions.length === 0 ? (
              <p className="rounded-xl border border-dashed border-[#E4E8F1] bg-white p-3 text-xs text-[#64748B]">
                No previous conversations yet.
              </p>
            ) : (
              <ul className="space-y-1.5">
                {sessions.map((s) => {
                  const selected = s.id === sessionId;
                  return (
                    <li key={s.id}>
                      <button
                        type="button"
                        onClick={() => void handleOpenSession(s.id)}
                        className={`w-full rounded-xl border px-3 py-2 text-left transition ${
                          selected
                            ? "border-[#2563D9] bg-[#EEF3FF] text-[#17243D]"
                            : "border-[#E4E8F1] bg-white text-[#17243D] hover:border-[#D8E3FB]"
                        }`}
                      >
                        <p className="truncate text-xs font-semibold">
                          Session · {s.language === "hi" ? "हिन्दी" : "EN"}
                        </p>
                        <p className="mt-0.5 text-[11px] text-[#64748B] tabular-nums">
                          {formatIstDateTime(s.last_active_at)}
                        </p>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </aside>
        ) : null}

        {/* Conversation Scroll Canvas */}
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex-1 space-y-4 overflow-y-auto p-4">
            {messages.length === 0 ? (
              <div className="space-y-4">
                <div className="rounded-2xl border border-[#D8E3FB] bg-[#F1F5FC] p-4 text-sm text-[#17243D]">
                  <p className="font-semibold">
                    {language === "hi"
                      ? `नमस्ते! मैं ${resolvedSchoolTitle} हूँ।`
                      : `Hello! I am ${resolvedSchoolTitle}.`}
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-[#64748B]">
                    {scope === "public"
                      ? language === "hi"
                        ? "प्रवेश, विद्यालय सुविधाओं, नीतियों और आगामी सार्वजनिक अवकाशों के बारे में पूछें।"
                        : "Ask about admissions, campus facilities, school policies, and upcoming public holidays."
                      : language === "hi"
                        ? "मैं केवल सत्यापित विद्यालय दस्तावेज़ों और आपकी अधिकृत जानकारी के आधार पर उत्तर देता हूँ।"
                        : "Answers are grounded strictly in verified school documents and your role-permitted records."}
                  </p>
                </div>

                <div>
                  <p className="mb-2 text-[11px] font-semibold tracking-wider text-[#64748B] uppercase">
                    {language === "hi" ? "सुझाए गए प्रश्न" : "Suggested questions"}
                  </p>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {prompts.map((prompt) => (
                      <button
                        key={prompt.id}
                        type="button"
                        disabled={sending || publicMissingSlug}
                        onClick={() => void submitQuestion(prompt.question)}
                        className="rounded-xl border border-[#D8E3FB] bg-[#EEF3FF] px-3 py-2.5 text-left transition hover:border-[#2563D9] hover:bg-[#E7F6FC] disabled:opacity-50"
                      >
                        <p className="text-xs font-semibold text-[#1648C7]">{prompt.label}</p>
                        <p className="mt-0.5 line-clamp-2 text-[11px] text-[#17243D]/80">
                          {prompt.question}
                        </p>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            ) : (
              <>
                {messages.map((m) => (
                  <ChatbotMessageCard
                    key={m.id}
                    message={m}
                    language={language}
                    onFeedback={handleFeedback}
                  />
                ))}

                {sending ? (
                  <div className="flex justify-start">
                    <div className="rounded-[18px] border border-[#D8E3FB] bg-[#F1F5FC] px-4 py-2.5 text-xs font-medium text-[#1648C7]">
                      {language === "hi"
                        ? "विद्यालय अभिलेख जाँचे जा रहे हैं..."
                        : "Checking school records..."}
                    </div>
                  </div>
                ) : null}

                {/* Quick follow-up prompt strip when a thread is active */}
                {!sending && messages.length > 0 ? (
                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    {prompts.slice(0, 3).map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => void submitQuestion(p.question)}
                        className="rounded-full border border-[#D8E3FB] bg-[#EEF3FF] px-2.5 py-1 text-[11px] font-medium text-[#1648C7] transition hover:border-[#2563D9]"
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                ) : null}
              </>
            )}
            <div ref={threadEndRef} />
          </div>

          {/* Bottom-pinned Composer */}
          <form
            onSubmit={handleFormSubmit}
            className="shrink-0 border-t border-[#E4E8F1] bg-white p-3"
          >
            {inputHint ? (
              <p role="alert" className="mb-2 text-xs font-medium text-[#D34F5B]">
                {inputHint}
              </p>
            ) : null}

            <div className="flex items-center gap-2">
              <input
                ref={inputRef}
                type="text"
                value={draft}
                onChange={(e) => {
                  setDraft(e.target.value);
                  if (inputHint) setInputHint(null);
                }}
                disabled={sending || publicMissingSlug}
                maxLength={2000}
                placeholder={
                  messages.length > 0
                    ? language === "hi"
                      ? "एक और प्रश्न पूछें..."
                      : "Ask another question..."
                    : language === "hi"
                      ? "विद्यालय के बारे में पूछें..."
                      : "Ask a school question..."
                }
                aria-label="Ask the school AI assistant"
                className="min-w-0 flex-1 rounded-xl border border-[#E4E8F1] bg-[#F5F6FA] px-3.5 py-2.5 text-sm text-[#17243D] placeholder:text-[#64748B] focus:border-[#2563D9] focus:bg-white focus:outline-none"
              />
              <button
                type="submit"
                disabled={sending || publicMissingSlug}
                aria-label="Send question"
                className="inline-flex shrink-0 items-center justify-center rounded-xl bg-[#2563D9] px-3.5 py-2.5 text-white shadow-xs transition hover:bg-[#1648C7] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1648C7] disabled:opacity-50"
              >
                <SendHorizontal className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </form>
        </div>
      </div>
    </section>
  );
}

/**
 * Convenience export for standalone Expanded AI Workspace embedding.
 */
export function SchoolChatbotWorkspace(
  props: Omit<SchoolChatbotCompanionProps, "defaultMode" | "inline">,
) {
  return <SchoolChatbotCompanion {...props} defaultMode="expanded" inline />;
}
