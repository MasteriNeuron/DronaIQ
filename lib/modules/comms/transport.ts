import { ApiError } from "@/lib/api/errors";

export type FetchLike = typeof fetch;

export async function sendDltMessage(input: {
  provider: string;
  apiKey: string;
  entityId: string;
  senderId: string;
  templateId: string;
  to: string;
  body: string;
}, fetchImpl: FetchLike = fetch): Promise<{ providerMessageId: string }> {
  let response: Response;
  if (input.provider === "msg91") {
    response = await fetchImpl("https://control.msg91.com/api/v5/flow", {
      method: "POST",
      headers: { authkey: input.apiKey, "Content-Type": "application/json" },
      body: JSON.stringify({
        template_id: input.templateId,
        sender: input.senderId,
        entity_id: input.entityId,
        recipients: [{ mobiles: input.to.replace(/\D/g, ""), message: input.body }],
      }),
      signal: AbortSignal.timeout(10_000),
    });
  } else if (input.provider === "textlocal") {
    const body = new URLSearchParams({
      apikey: input.apiKey,
      numbers: input.to.replace(/\D/g, ""),
      sender: input.senderId,
      message: input.body,
      entity_id: input.entityId,
      template_id: input.templateId,
    });
    response = await fetchImpl("https://api.textlocal.in/send/", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body,
      signal: AbortSignal.timeout(10_000),
    });
  } else {
    throw new ApiError(503, "communications_provider_adapter_unconfigured");
  }
  if (!response.ok) throw new ApiError(502, "sms_provider_rejected");
  const result = await response.json() as { request_id?: string; message?: string[]; status?: string };
  const providerMessageId = result.request_id ?? result.message?.[0];
  if (!providerMessageId || (result.status && result.status !== "success")) {
    throw new ApiError(502, "sms_provider_missing_message_id");
  }
  return { providerMessageId };
}

export async function sendWhatsAppTemplate(input: {
  phoneNumberId: string;
  accessToken: string;
  to: string;
  templateName: string;
  language: string;
  variableKeys: string[];
  params: Record<string, string>;
}, fetchImpl: FetchLike = fetch): Promise<string> {
  const missing = input.variableKeys.filter((key) => !input.params[key]?.trim());
  if (missing.length) throw new ApiError(422, "missing_template_variable");

  const response = await fetchImpl(`https://graph.facebook.com/v21.0/${encodeURIComponent(input.phoneNumberId)}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${input.accessToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      to: input.to.replace(/\D/g, ""),
      type: "template",
      template: {
        name: input.templateName,
        language: { code: input.language },
        ...(input.variableKeys.length ? {
          components: [{
            type: "body",
            parameters: input.variableKeys.map((key) => ({ type: "text", text: input.params[key]!.slice(0, 1024) })),
          }],
        } : {}),
      },
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new ApiError(502, "whatsapp_provider_rejected");
  const result = await response.json() as { messages?: Array<{ id?: string }> };
  const providerMessageId = result.messages?.[0]?.id;
  if (!providerMessageId) throw new ApiError(502, "whatsapp_provider_missing_message_id");
  return providerMessageId;
}
