export interface Analytics {
  as_of: string; window: { from: string; to: string }; latest_provider_confirmation_at: string | null; confirmation_stale: boolean;
  by_channel: Record<string, { total: number; queued: number; sent_unconfirmed: number; delivered: number; read: number; failed: number; dead_letter: number; suppressed: number; success_rate: number | null; read_rate: number | null; cost_paise: number }>;
  failure_reasons: Array<{ error: string; count: number }>; suppression_reasons: Array<{ reason: string; count: number }>; failure_trend: Array<{ day: string; failed: number; total: number }>;
  guardian_engagement: { delivered: number; read: number; critical_delivered: number; critical_acknowledged: number };
  critical_undelivered: { count: number; oldest_minutes: number };
}
export interface OutboxRow {
  id: string; channel: string; category: string; recipient_kind: string; template_key: string | null; template_version: number | null; status: string; suppress_reason: string | null; attempts: number; max_attempts: number;
  next_attempt_at: string | null; provider: string | null; error_code: string | null; cost_paise: number | null; source_type: string | null; sent_at: string | null; delivered_at: string | null; read_at: string | null; acknowledged_at: string | null; created_at: string;
}
export interface TemplateVersion { id: string; template_key: string; channel: string; locale: string; version: number; category: string; subject: string | null; body: string; variable_keys: string[]; status: string; created_by?: string; approved_by?: string | null; created_at: string; approved_at?: string | null }
export interface SystemTemplate { template_key: string; channel: string; locale: string; version: number; category: string; subject: string | null; body: string; variable_keys: string[] }
export interface Campaign {
  id: string; name: string; template_key: string; category: string; channels: string[]; locale: string; audience_type: string; audience_filter: Record<string, string>; send_at: string; status: string; recipients: number;
  created_by: string; created_at: string; cancelled_at: string | null; progress: Record<string, number>;
}
export interface Emergency { id: string; title: string; severity: string; audience_type: string; channels: string[]; status: string; created_at: string; decided_at: string | null; released_at: string | null; recipient_count: number | null; created_by?: string }
export interface MyContacts {
  owner_id: string; contacts: Array<{ id: string; channel: string; value_masked: string; status: string; verified_at: string | null; created_at: string }>;
  preferences: Array<{ channel: string; category: string; opted_in: boolean; updated_at: string }>; quiet_hours: { starts_at: string; ends_at: string } | null;
}
export interface QuotaRow { channel: string; daily_limit: number; is_default: boolean; used: number }
export interface Caps { userId: string; role: string; manage: boolean; emergency: boolean; emergencyApprove: boolean; notificationsRead: boolean }
