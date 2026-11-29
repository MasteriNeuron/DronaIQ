export type Channel = "whatsapp" | "sms" | "email" | "in_app";
export type MessageCategory = "utility" | "marketing" | "authentication" | "service";
export type Audience = "parent" | "principal" | "staff";

export interface SendRequest {
  tenantId: string;
  channel: Channel;
  category: MessageCategory;
  eventType: string;
  templateName: string;
  language?: string;
  /** E.164 Indian mobile, e.g. +919876543210. */
  recipientPhone: string;
  variables: string[];
  /** Same key => same message: a retry can never send or charge twice. */
  idempotencyKey: string;
  /** Needed for marketing: ties the message to a student's recorded promotional consent. */
  studentId?: string;
}

/** What a channel adapter (WhatsApp today, SMS/Email later) must implement. It never touches billing or consent. */
export interface ChannelProvider {
  readonly channel: Channel;
  send(req: SendRequest): Promise<{ providerMessageId: string }>;
}

export type DispatchStatus =
  | "sent" | "duplicate" | "blocked_low_balance" | "blocked_not_entitled" | "blocked_no_account"
  | "blocked_no_consent" | "blocked_no_provider" | "failed";
export interface DispatchOutcome { status: DispatchStatus; logId?: string }

/** What business modules call. They name an event and an audience; they never name a channel or a vendor. */
export interface NotifyRequest {
  tenantId: string;
  eventType: string;
  audience: Audience;
  /** Required for the parent audience; principal/staff use the recipient stored in notification_preferences. */
  recipientPhone?: string;
  variables: string[];
  idempotencyKey: string;
  studentId?: string;
}
