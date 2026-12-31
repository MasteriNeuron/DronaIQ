import "server-only";
import { call, type Rpc } from "@/lib/db/rpc";
import { ApiError } from "@/lib/api/errors";
import { decryptSecret } from "@/lib/modules/ai-orchestrator/provider-crypto";
import { sendDltMessage, sendWhatsAppTemplate, type FetchLike } from "../transport";
import { renderCommsTemplate } from "../service";
import { PermanentSendError, TransientSendError, type ChannelAdapter, type OutboundMessage } from "./adapters";

interface Runtime { provider_key: string; dlt_entity_id: string | null; default_sender_id: string | null; whatsapp_phone_number_id: string | null; encrypted_api_key: string | null; is_enabled: boolean }
interface RegisteredTemplate { channel: string; template_key: string; dlt_template_id: string | null; sender_id: string | null; whatsapp_template_name: string | null; language_code: string; body_template: string; variable_keys: string[]; approval_status: string; is_active: boolean }

const PHONE = /^\+91[6-9]\d{9}$/;

/**
 * SMS (TRAI DLT) and WhatsApp through the school's own configured provider (comms_channel_configs, 043). Both are regulated:
 * the text must match a template registered and approved with the operator, so a message is sent only when the template key also exists,
 * approved, in comms_templates. Otherwise it fails permanently (nothing is sent) rather than sending unregistered text.
 */
export function createProviderAdapters(db: Rpc, opts: { fetchImpl?: FetchLike; sendDlt?: typeof sendDltMessage } = {}): ChannelAdapter[] {
  async function runtime(tenantId: string, channel: "sms_dlt" | "whatsapp"): Promise<Runtime> {
    const c = await call<Runtime | null>(db, "comms_config_runtime", { p_tenant_id: tenantId, p_channel: channel });
    if (!c?.is_enabled) throw new PermanentSendError("channel_not_configured");
    if (c.provider_key === "mock") throw new PermanentSendError("mock_provider_never_delivers");
    if (!c.encrypted_api_key) throw new TransientSendError("provider_secret_missing");
    return c;
  }
  async function registered(tenantId: string, channel: "sms_dlt" | "whatsapp", key: string | null): Promise<RegisteredTemplate> {
    const all = await call<RegisteredTemplate[]>(db, "comms_templates_list", { p_tenant_id: tenantId });
    const t = all.find((x) => x.channel === channel && x.template_key === key && x.is_active && x.approval_status === "approved");
    if (!t) throw new PermanentSendError(channel === "sms_dlt" ? "dlt_template_unregistered" : "whatsapp_template_unregistered");
    return t;
  }
  const keyFor = (c: Runtime, tenantId: string) => { try { return decryptSecret(c.encrypted_api_key!, tenantId); } catch { throw new TransientSendError("provider_secret_unreadable"); } };
  const classify = (e: unknown): never => {
    if (e instanceof PermanentSendError || e instanceof TransientSendError) throw e;
    if (e instanceof ApiError) { if (e.status === 422) throw new PermanentSendError(e.code); throw new TransientSendError(e.code); }
    throw new TransientSendError("provider_timeout");
  };

  const sms: ChannelAdapter = {
    channel: "sms",
    async send(msg: OutboundMessage) {
      try {
        if (!msg.address || !PHONE.test(msg.address)) throw new PermanentSendError("invalid_address");
        const c = await runtime(msg.tenantId, "sms_dlt");
        const t = await registered(msg.tenantId, "sms_dlt", msg.templateKey);
        if (!c.dlt_entity_id || !c.default_sender_id || !t.dlt_template_id) throw new PermanentSendError("dlt_not_configured");
        const body = renderCommsTemplate(t.body_template, t.variable_keys, msg.variables);
        const r = await (opts.sendDlt ?? ((i) => sendDltMessage(i, opts.fetchImpl)))({ provider: c.provider_key, apiKey: keyFor(c, msg.tenantId), entityId: c.dlt_entity_id, senderId: t.sender_id ?? c.default_sender_id, templateId: t.dlt_template_id, to: msg.address, body });
        return { providerMessageId: r.providerMessageId, provider: c.provider_key };
      } catch (e) { return classify(e); }
    },
  };
  const whatsapp: ChannelAdapter = {
    channel: "whatsapp",
    async send(msg: OutboundMessage) {
      try {
        if (!msg.address || !PHONE.test(msg.address)) throw new PermanentSendError("invalid_address");
        const c = await runtime(msg.tenantId, "whatsapp");
        const t = await registered(msg.tenantId, "whatsapp", msg.templateKey);
        if (!c.whatsapp_phone_number_id || !t.whatsapp_template_name) throw new PermanentSendError("whatsapp_not_configured");
        const id = await sendWhatsAppTemplate({ phoneNumberId: c.whatsapp_phone_number_id, accessToken: keyFor(c, msg.tenantId), to: msg.address, templateName: t.whatsapp_template_name,
          language: t.language_code, variableKeys: t.variable_keys, params: msg.variables }, opts.fetchImpl);
        return { providerMessageId: id, provider: c.provider_key };
      } catch (e) { return classify(e); }
    },
  };
  return [sms, whatsapp];
}
