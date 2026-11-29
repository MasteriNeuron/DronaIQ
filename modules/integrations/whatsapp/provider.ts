import { call, rows, type Rpc } from "@/lib/db/rpc";
import type { ChannelProvider, SendRequest } from "@/core/notifications/types";
import type { TokenVault } from "./crypto";

const GRAPH = "https://graph.facebook.com/v21.0";

/** WhatsApp Cloud API adapter for the school's OWN WABA. The token is decrypted per send and never logged or cached. */
export function createWhatsAppProvider(deps: { db: Rpc; vault: TokenVault; fetchImpl?: typeof fetch }): ChannelProvider {
  const f = deps.fetchImpl ?? fetch;
  return {
    channel: "whatsapp",
    async send(req: SendRequest) {
      const acct = rows<{ phone_number_id: string; access_token_ciphertext: string }>(
        await call(deps.db, "whatsapp_account_for_send", { p_tenant_id: req.tenantId }))[0];
      if (!acct) throw new Error("no verified WhatsApp account");
      const token = deps.vault.decrypt(req.tenantId, acct.access_token_ciphertext);
      const res = await f(`${GRAPH}/${encodeURIComponent(acct.phone_number_id)}/messages`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          messaging_product: "whatsapp", to: req.recipientPhone.replace("+", ""), type: "template",
          template: { name: req.templateName, language: { code: req.language ?? "en" },
            components: [{ type: "body", parameters: req.variables.map((text) => ({ type: "text", text: text.slice(0, 1024) })) }] },
        }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) throw new Error(`whatsapp_http_${res.status}`);
      const j = (await res.json()) as { messages?: { id: string }[] };
      const id = j.messages?.[0]?.id;
      if (!id) throw new Error("whatsapp_no_message_id");
      return { providerMessageId: id };
    },
  };
}

/** Saves a school's WABA credentials: the token is encrypted before it ever reaches the database. */
export async function saveWhatsAppAccount(deps: { db: Rpc; vault: TokenVault }, a: {
  tenantId: string; wabaId: string; phoneNumberId: string; displayPhone?: string; accessToken: string;
}) {
  const { ciphertext, keyVersion } = deps.vault.encrypt(a.tenantId, a.accessToken);
  return call<string>(deps.db, "whatsapp_save_account", {
    p_tenant_id: a.tenantId, p_waba_id: a.wabaId, p_phone_number_id: a.phoneNumberId,
    p_display_phone: a.displayPhone ?? null, p_ciphertext: ciphertext, p_key_version: keyVersion,
  });
}
