import { portalFetchJson } from "@/lib/portal/api";
import type { Analytics, Campaign, Emergency, MyContacts, OutboxRow, QuotaRow, SystemTemplate, TemplateVersion } from "./types";

const P = "/api/v1/comms/platform";
const qs = (o: Record<string, string | number | boolean | null | undefined>): string => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== null && v !== "") p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : "";
};
type Body = Record<string, unknown>;
type Opt = { signal?: AbortSignal };
const get = <T>(path: string, o?: Opt) => portalFetchJson<T>(path, { signal: o?.signal });
const send = <T>(method: "POST" | "PUT", path: string, body?: Body) => portalFetchJson<T>(path, { method, body });

/** Every call the screens make. `tests/comms-platform-ui.test.ts` checks each path against the route files, so a rename cannot leave a dead button. */
export const api = {
  analytics: (f: { from?: string; to?: string } = {}, o?: Opt) => get<Analytics>(`${P}/analytics${qs(f)}`, o),
  outbox: (f: { status?: string; channel?: string; category?: string; template_key?: string; source_type?: string } = {}, o?: Opt) => get<{ items: OutboxRow[] }>(`${P}/outbox${qs(f)}`, o),
  requeue: (id: string) => send<Body>("POST", `${P}/outbox/${id}/requeue`),
  templates: (o?: Opt) => get<{ items: TemplateVersion[]; defaults: SystemTemplate[] }>(`${P}/templates`, o),
  createTemplate: (b: Body) => send<TemplateVersion>("POST", `${P}/templates`, b),
  approveTemplate: (id: string) => send<Body>("POST", `${P}/templates/${id}/approve`),
  campaigns: (o?: Opt) => get<{ items: Campaign[] }>(`${P}/campaigns`, o),
  createCampaign: (b: Body) => send<{ id: string; recipients: number; messages: number; send_at: string }>("POST", `${P}/campaigns`, b),
  cancelCampaign: (id: string) => send<{ unsent_cancelled: number }>("POST", `${P}/campaigns/${id}/cancel`),
  emergencies: (o?: Opt) => get<{ items: Emergency[] }>(`${P}/emergencies`, o),
  createEmergency: (b: Body) => send<Body>("POST", `${P}/emergencies`, b),
  decideEmergency: (id: string, b: Body) => send<Body>("POST", `${P}/emergencies/${id}/decide`, b),
  releaseEmergency: (id: string) => send<Body>("POST", `${P}/emergencies/${id}/release`),
  cancelEmergency: (id: string) => send<Body>("POST", `${P}/emergencies/${id}/cancel`),
  quotas: (o?: Opt) => get<{ day: string; items: QuotaRow[] }>(`${P}/quotas`, o),
  setQuota: (b: Body) => send<Body>("PUT", `${P}/quotas`, b),
  mine: (o?: Opt) => get<MyContacts>(`${P}/contacts`, o),
  addContact: (b: Body) => send<{ id: string }>("POST", `${P}/contacts`, b),
  contactCode: (id: string) => send<Body>("POST", `${P}/contacts/${id}/code`),
  verifyContact: (id: string, b: Body) => send<{ verified: boolean; reason?: string }>("POST", `${P}/contacts/${id}/verify`, b),
  revokeContact: (id: string) => send<Body>("POST", `${P}/contacts/${id}/revoke`),
  setPreference: (b: Body) => send<Body>("PUT", `${P}/preferences`, b),
  setQuietHours: (b: Body) => send<Body>("PUT", `${P}/quiet-hours`, b),
  verifyAudit: (o?: Opt) => get<{ intact: boolean; checked: number; first_broken_seq?: number }>(`${P}/audit/verify`, o),
};

/** The route behind every call above (ID marks a path segment), for the contract test. */
export const API_PATHS: ReadonlyArray<readonly [string, string]> = [
  ["GET", `${P}/analytics`], ["GET", `${P}/outbox`], ["POST", `${P}/outbox/ID/requeue`], ["GET", `${P}/templates`], ["POST", `${P}/templates`], ["POST", `${P}/templates/ID/approve`],
  ["GET", `${P}/campaigns`], ["POST", `${P}/campaigns`], ["POST", `${P}/campaigns/ID/cancel`],
  ["GET", `${P}/emergencies`], ["POST", `${P}/emergencies`], ["POST", `${P}/emergencies/ID/decide`], ["POST", `${P}/emergencies/ID/release`], ["POST", `${P}/emergencies/ID/cancel`],
  ["GET", `${P}/quotas`], ["PUT", `${P}/quotas`], ["GET", `${P}/contacts`], ["POST", `${P}/contacts`], ["POST", `${P}/contacts/ID/code`], ["POST", `${P}/contacts/ID/verify`], ["POST", `${P}/contacts/ID/revoke`],
  ["PUT", `${P}/preferences`], ["PUT", `${P}/quiet-hours`], ["GET", `${P}/audit/verify`],
];
