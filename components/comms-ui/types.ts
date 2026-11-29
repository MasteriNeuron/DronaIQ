export type CommsChannel = "sms" | "whatsapp";

export type TemplateApprovalStatus =
  | "draft"
  | "pending"
  | "approved"
  | "rejected";

export type TemplateCategory =
  | "utility"
  | "marketing"
  | "authentication"
  | "service"
  | string;

export type ReadinessState =
  | "ready"
  | "needs_review"
  | "not_configured"
  | "not_verified";

export type PreflightCheckStatus =
  | "passed"
  | "needs_review"
  | "blocked"
  | "unavailable";

export type DispatchRecordStatus =
  | "draft"
  | "pending_approval"
  | "scheduled"
  | "queued"
  | "dispatched"
  | "sent"
  | "delivered"
  | "read"
  | "failed"
  | "blocked"
  | "blocked_low_balance"
  | "blocked_no_consent";

export interface CommsTemplateVariableDef {
  /** Key identifying the placeholder occurrence (`var_1`, `1`, `student_name`, etc.). */
  key: string;
  /** Exact syntax token inside template body (`{#var#}` or `{{1}}`). */
  token: string;
  label?: string | null;
  required?: boolean;
  exampleValue?: string | null;
}

export interface CommsTemplateButton {
  type: "url" | "phone" | "quick_reply";
  label: string;
}

export interface CommsTemplateItem {
  id: string;
  templateKey?: string;
  name: string;
  channel: CommsChannel;
  category: TemplateCategory;
  language: string;
  approvalStatus: TemplateApprovalStatus;
  /** TRAI DLT Sender ID / Header (strictly for `channel === "sms"`). */
  dltSenderId?: string | null;
  /** TRAI DLT Registered Template ID (strictly for `channel === "sms"`). */
  dltTemplateId?: string | null;
  /** WhatsApp Business Template Name / Meta ID (strictly for `channel === "whatsapp"`). */
  whatsappTemplateName?: string | null;
  headerText?: string | null;
  body: string;
  footerText?: string | null;
  buttons?: readonly CommsTemplateButton[];
  variables?: readonly CommsTemplateVariableDef[];
  updatedAt: string;
}

export interface CommsAudienceSummary {
  id: string;
  label: string;
  /** Aggregate recipient counts only (no raw phone numbers or personal PII lists). */
  totalCount?: number | null;
  eligibleCount?: number | null;
  excludedCount?: number | null;
  missingConsentCount?: number | null;
  exclusionSummary?: string | null;
  consentState: PreflightCheckStatus;
}

export interface CommsPreflightCheck {
  id: string;
  label: string;
  status: PreflightCheckStatus;
  detail?: string | null;
}

export interface CommsComplianceSummary {
  dltEntityRegistration: {
    state: ReadinessState;
    entityIdMasked?: string | null;
    detail?: string | null;
  };
  senderHeaderRegistration: {
    state: ReadinessState;
    approvedHeadersCount?: number | null;
    configuredHeader?: string | null;
  };
  dltTemplateApproval: {
    state: ReadinessState;
    approvedCount?: number | null;
  };
  whatsappAccountConnection: {
    state: ReadinessState;
    wabaDisplayName?: string | null;
    detail?: string | null;
  };
  whatsappTemplateApproval: {
    state: ReadinessState;
    approvedCount?: number | null;
  };
  consentPolicy: {
    state: ReadinessState;
    summaryText?: string | null;
  };
  quietHoursPolicy: {
    state: ReadinessState;
    isQuietHoursActive?: boolean | null;
    quietWindowLabel?: string | null;
    reopensAtLabel?: string | null;
    summaryText?: string | null;
  };
  providerConnectivity: {
    state: ReadinessState;
    detail?: string | null;
  };
  /** Authoritative backend-supplied preflight checklist before dispatch. */
  preflightChecks?: readonly CommsPreflightCheck[];
}

export interface CommsDispatchPayload {
  channel: CommsChannel;
  templateId: string;
  audienceId: string;
  variables: Record<string, string>;
  scheduledForIso?: string | null;
}

export interface CommsDispatchResult {
  outcome:
    | "queued"
    | "scheduled"
    | "pending_approval"
    | "blocked"
    | "error";
  message?: string | null;
  dispatchId?: string | null;
  providerRef?: string | null;
}

export interface CommsDispatchRecord {
  id: string;
  templateName: string;
  channel: CommsChannel;
  audienceLabel: string;
  recipientCount?: number | null;
  scheduledAt?: string | null;
  dispatchedAt?: string | null;
  createdAt: string;
  status: DispatchRecordStatus;
  providerReference?: string | null;
  statusDetail?: string | null;
}

export interface CommsWorkspaceProps {
  schoolName?: string | null;
  academicSession?: string | null;
  contextLabel?: string | null;
  canDispatch?: boolean;
  compliance: CommsComplianceSummary | null;
  complianceAvailable?: boolean;
  templates: readonly CommsTemplateItem[];
  templatesAvailable?: boolean;
  audiences: readonly CommsAudienceSummary[];
  dispatchHistory: readonly CommsDispatchRecord[];
  historyAvailable?: boolean;
  loading?: boolean;
  refreshing?: boolean;
  errorMessage?: string | null;
  staleErrorMessage?: string | null;
  authState?: "ok" | "unauthorized" | "forbidden";
  onRefresh?: () => void;
  onRetry?: () => void;
  onDispatchMessage?: (
    payload: CommsDispatchPayload
  ) => Promise<CommsDispatchResult>;
  className?: string;
}
